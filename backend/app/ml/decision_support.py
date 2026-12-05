"""Aide à la décision : profils de fokontany (k-moyennes) et mesures choisies par un modèle d'impact.

L'IA propose, l'agent de la Commune décide.
Modèles utilisés :
- k-moyennes (scikit-learn) : regroupe les fokontany en profils ;
- modèle d'impact (régression Ridge, entraînée sur l'historique mensuel) : prédit le parc dans 6 mois
  en fonction des nouvelles entrées (le levier de la Commune) et de l'état du fokontany ;
- optimisation : pour chaque fokontany, on teste avec le modèle chaque mesure possible (aucune, gel, plafond,
  ouverture de 6 à 30 autorisations) et on garde celle qui rapproche le plus le parc de l'équilibre
  (niveau justifié par la demande de transport) ;
- forêt aléatoire « Hausse par zone » : évolution prévue à 3 mois, utilisée pour les profils.
Les campagnes de contrôle restent proposées par une règle sur le registre (non conformes, signalements).
1. Indicateurs par fokontany : saturation (véhicules par rapport à la demande de transport), croissance sur 12 mois,
   hausse prévue à 3 mois (forêt aléatoire « Hausse par zone »), tension des demandes d'autorisation,
   taux de non-conformité du registre, signalements des 90 derniers jours.
2. Regroupement en profils (k-moyennes, 3 à 6 groupes selon la silhouette), nommés d'après leur trait le plus marqué.
3. Mesures proposées par règles explicables, avec effet attendu calculé par le simulateur
   (F(t+1) = F(t) + entrées − retraits) et les raisons chiffrées. Rien n'est appliqué automatiquement.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.linear_model import Ridge
from sklearn.metrics import silhouette_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

DATE, Y = "date_reference", "nombre_vehicules_actifs"
FEATURES = ["saturation", "croissance_12m", "prevision_3m", "tension", "non_conformite", "incidents"]
FEATURE_LABELS = {
    "saturation": "Saturation (véhicules / demande, 1 = médiane)",
    "croissance_12m": "Croissance sur 12 mois (%)",
    "prevision_3m": "Hausse prévue à 3 mois (%)",
    "tension": "Demandes / autorisations délivrées",
    "non_conformite": "Non conformes au registre (%)",
    "incidents": "Signalements (90 jours)",
}

# Traits qui donnent leur nom aux profils : (indicateur, sens) -> nom, description, mesure type
TRAITS = {
    ("saturation", 1): ("Saturée", "Plus de véhicules que la demande de transport ne le justifie.",
                        "Geler ou limiter les nouvelles autorisations."),
    ("saturation", -1): ("Sous-desservie", "Peu de véhicules pour la demande de transport.",
                         "Ouvrir de nouvelles autorisations."),
    ("prevision_3m", 1): ("En forte croissance", "Le modèle prévoit une hausse du parc dans les 3 mois.",
                          "Surveiller et plafonner les autorisations."),
    ("croissance_12m", 1): ("En forte croissance", "Le parc a nettement augmenté sur 12 mois.",
                            "Surveiller et plafonner les autorisations."),
    ("croissance_12m", -1): ("En recul", "Le parc diminue : véhicules retirés non remplacés.",
                             "Vérifier la desserte, ouvrir des autorisations si la demande reste forte."),
    ("prevision_3m", -1): ("En recul", "Le modèle prévoit une baisse du parc.",
                           "Vérifier la desserte, ouvrir des autorisations si la demande reste forte."),
    ("tension", 1): ("Forte demande d'autorisations", "Beaucoup de demandes d'autorisation pour peu d'autorisations délivrées.",
                     "Examiner les demandes en attente."),
    ("non_conformite", 1): ("À risque (conformité)", "Beaucoup de véhicules non conformes au registre.",
                            "Renforcer les contrôles."),
    ("incidents", 1): ("Accidentogène", "Beaucoup de signalements sur la route.", "Contrôles et aménagements de sécurité."),
}
BALANCED = ("Équilibrée", "Indicateurs proches de la moyenne de la ville.", "Pas de mesure particulière : suivi courant.")
COLORS = ["#0E8C83", "#3BA3E0", "#D9822B", "#6D4AB0", "#C2413A", "#0F1F3D"]


IMPACT_H = 6  # mois
IMPACT_FEATURES = ["parc", "var_3m", "var_12m", "retraits_6m", "demandes_3m", "demande", "densite", "acces", "eco",
                   "mois", "entrees_futures"]
IMPACT_LABELS = {
    "parc": "taille actuelle du parc", "var_3m": "évolution des 3 derniers mois", "var_12m": "évolution sur 12 mois",
    "retraits_6m": "véhicules retirés", "demandes_3m": "demandes d'autorisation", "demande": "demande de transport",
    "densite": "densité urbaine", "acces": "accessibilité routière", "eco": "activité économique", "mois": "saison",
}
RAWCOLS = {"nombre_vehicules_actifs": "parc", "nouvelles_immatriculations": "entrees", "vehicules_retires": "retraits",
           "nombre_demandes_autorisation": "demandes", "autorisations_delivrees": "delivrees",
           "indice_demande_transport_simule": "demande", "indice_densite_urbaine": "densite",
           "indice_accessibilite_routiere": "acces", "indice_activite_economique_simule": "eco"}


def _monthly(raw: pd.DataFrame) -> pd.DataFrame:
    d = raw.copy()
    d[DATE] = pd.to_datetime(d[DATE])
    for c in RAWCOLS:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    sums = {c: "sum" for c in ("nombre_vehicules_actifs", "nouvelles_immatriculations", "vehicules_retires",
                               "nombre_demandes_autorisation", "autorisations_delivrees")}
    means = {c: "mean" for c in ("indice_demande_transport_simule", "indice_densite_urbaine",
                                 "indice_accessibilite_routiere", "indice_activite_economique_simule")}
    m = d.groupby(["fokontany", DATE]).agg({**sums, **means}).rename(columns=RAWCOLS).reset_index()
    return m.sort_values(["fokontany", DATE]).reset_index(drop=True)


def _impact_features(m: pd.DataFrame) -> pd.DataFrame:
    g = m.groupby("fokontany")
    X = pd.DataFrame(index=m.index)
    X["parc"] = m.parc
    X["var_3m"] = m.parc - g.parc.shift(3)
    X["var_12m"] = m.parc - g.parc.shift(12)
    X["retraits_6m"] = g.retraits.transform(lambda s: s.rolling(6).mean())
    X["demandes_3m"] = g.demandes.transform(lambda s: s.rolling(3).mean())
    for c in ("demande", "densite", "acces", "eco"):
        X[c] = m[c]
    X["mois"] = m[DATE].dt.month
    # Levier de la Commune : nouvelles entrées moyennes pendant les 6 mois qui suivent
    X["entrees_futures"] = g.entrees.transform(lambda s: s[::-1].rolling(IMPACT_H).mean()[::-1].shift(-1))
    return X


def train_impact(m: pd.DataFrame) -> dict:
    """Entraîne le modèle d'impact ; l'évalue sur les 12 derniers mois jamais vus."""
    X = _impact_features(m)
    y = m.groupby("fokontany").parc.shift(-IMPACT_H) - m.parc
    ok = X.notna().all(axis=1) & y.notna()
    last = m[DATE].max()
    target_date = m[DATE] + pd.DateOffset(months=IMPACT_H)
    tr, te = ok & (target_date < last - pd.DateOffset(months=12)), ok & (target_date >= last - pd.DateOffset(months=12))
    pipe = make_pipeline(StandardScaler(), Ridge(alpha=1.0)).fit(X.loc[tr, IMPACT_FEATURES], y[tr])
    p = pipe.predict(X.loc[te, IMPACT_FEATURES])
    flux = IMPACT_H * (X.loc[te, "entrees_futures"] - X.loc[te, "retraits_6m"])
    metrics = {
        "mae": round(float(np.mean(np.abs(p - y[te]))), 1),
        "mae_flux": round(float(np.mean(np.abs(flux - y[te]))), 1),
        "mae_no_change": round(float(np.mean(np.abs(y[te]))), 1),
        "train_rows": int(tr.sum()), "test_rows": int(te.sum()),
    }
    final = make_pipeline(StandardScaler(), Ridge(alpha=1.0)).fit(X.loc[ok, IMPACT_FEATURES], y[ok])
    scaler, ridge = final.named_steps["standardscaler"], final.named_steps["ridge"]
    i = IMPACT_FEATURES.index("entrees_futures")
    effect = float(ridge.coef_[i] / scaler.scale_[i])  # véhicules en plus dans 6 mois par entrée mensuelle en plus
    now = (m[DATE] == last)
    cur = X[now].copy()
    cur["entrees_6m"] = m.groupby("fokontany").entrees.transform(lambda s: s.rolling(6, min_periods=1).mean())[now]
    cur["fokontany"] = m.loc[now, "fokontany"]
    return {"model": final, "metrics": metrics, "effect": effect, "current": cur.dropna(subset=IMPACT_FEATURES[:-1])}


def _contributions(model, row: pd.DataFrame) -> list[str]:
    """Les 3 facteurs qui pèsent le plus dans la prévision du modèle pour ce fokontany (hors levier)."""
    scaler, ridge = model.named_steps["standardscaler"], model.named_steps["ridge"]
    z = scaler.transform(row[IMPACT_FEATURES])[0]
    contrib = [(ridge.coef_[k] * z[k], z[k], f) for k, f in enumerate(IMPACT_FEATURES) if f not in ("entrees_futures", "mois")]
    top = sorted(contrib, key=lambda c: -abs(c[0]))[:3]
    return [f"{IMPACT_LABELS[f].capitalize()} ({'plus' if zz > 0 else 'moins'} que la moyenne) : tire le parc vers le "
            f"{'haut' if v > 0 else 'bas'}" for v, zz, f in top]


def _model_measure(impact: dict, row: pd.Series, k_ratio: float) -> dict | None:
    """Teste chaque mesure avec le modèle d'impact et garde celle qui rapproche le plus le parc de l'équilibre."""
    model = impact["model"]
    base = float(row.entrees_6m)
    target = float(row.demande) * k_ratio
    options = {"aucune": base, "gel": 0.0, "plafond": min(base, float(row.retraits_6m))}
    # On n'ouvre pas plus d'autorisations que de demandes reçues sur la période
    max_open = max(6, int(float(row.demandes_3m) * IMPACT_H))
    for nb in range(6, min(60, max_open) + 1, 6):
        options[f"ouvrir:{nb}"] = base + nb / IMPACT_H
    frame = pd.DataFrame([row[IMPACT_FEATURES[:-1]].astype(float)] * len(options))
    frame["entrees_futures"] = list(options.values())
    preds = dict(zip(options, float(row.parc) + model.predict(frame[IMPACT_FEATURES])))
    best = min(preds, key=lambda a: abs(preds[a] - target))
    gain = abs(preds["aucune"] - target) - abs(preds[best] - target)
    if best == "aucune" or gain < 3:
        return None
    kind, _, nb = best.partition(":")
    title = {"gel": f"Geler les nouvelles autorisations pendant {IMPACT_H} mois",
             "plafond": f"Plafonner à {round(min(base, float(row.retraits_6m)))} nouvelle(s) autorisation(s) par mois",
             "ouvrir": f"Ouvrir {nb} nouvelles autorisations sur {IMPACT_H} mois"}[kind]
    gap = preds["aucune"] - target
    return {
        "key": kind, "title": title, "target": round(target), "without": round(preds["aucune"]), "with": round(preds[best]),
        "gain": gain, "gap": gap, "factors": _contributions(model, frame.iloc[[0]]),
        "alternatives": {a.replace(":", " "): round(v) for a, v in preds.items()},
    }


def _pct(a: float, b: float) -> float:
    return (a - b) / b * 100 if b else 0.0


def zone_features(raw: pd.DataFrame, registry: dict[str, dict], incidents: dict[str, int],
                  growth3: dict[str, float]) -> pd.DataFrame:
    d = raw.copy()
    d[DATE] = pd.to_datetime(d[DATE])
    num = [Y, "nouvelles_immatriculations", "vehicules_retires", "nombre_demandes_autorisation",
           "autorisations_delivrees", "indice_demande_transport_simule", "indice_accessibilite_routiere"]
    for c in num:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    last = d[DATE].max()
    m12 = last - pd.DateOffset(months=12)
    rows = []
    for (fok, quartier, arr), g in d.groupby(["fokontany", "quartier", "arrondissement"], dropna=False):
        by_month = g.groupby(DATE)[Y].sum()
        parc = float(by_month.get(last, np.nan))
        if math.isnan(parc):
            continue
        before = float(by_month.get(m12, by_month.iloc[0]))
        recent = g[g[DATE] > m12]
        per_month = recent.groupby(DATE)
        mean_new = float(per_month["nouvelles_immatriculations"].sum().mean())
        mean_ret = float(per_month["vehicules_retires"].sum().mean())
        req = float(recent["nombre_demandes_autorisation"].sum())
        issued = float(recent["autorisations_delivrees"].sum())
        demand = float(g[g[DATE] > last - pd.DateOffset(months=3)]["indice_demande_transport_simule"].mean())
        reg = registry.get(fok, {})
        total = reg.get("total", 0)
        rows.append({
            "fokontany": fok, "quartier": quartier, "arrondissement": arr,
            "parc": parc, "mean_new": mean_new, "mean_retired": mean_ret,
            "mean_requests": req / 12, "mean_issued": issued / 12,
            "demand": demand if demand > 0 else np.nan,
            "croissance_12m": _pct(parc, before),
            "prevision_3m": growth3.get(fok, _pct(parc, float(by_month.iloc[-4])) if len(by_month) > 3 else 0.0),
            "tension": req / issued if issued else 1.0,
            "registry_total": total,
            "non_compliant": reg.get("non_compliant", 0),
            "non_conformite": reg["non_compliant"] / total * 100 if total >= 3 else np.nan,
            "incidents": float(incidents.get(fok, 0)),
        })
    f = pd.DataFrame(rows)
    ratio = f["parc"] / f["demand"]
    f["saturation"] = ratio / ratio.median()
    f["non_conformite"] = f["non_conformite"].fillna(f["non_conformite"].median()).fillna(0)
    f["saturation"] = f["saturation"].fillna(1.0)
    return f


def _name_clusters(centers_z: np.ndarray) -> list[tuple[str, str, str]]:
    """Nom de chaque profil = son trait le plus marqué (écart à la moyenne de la ville en écarts-types)."""
    out, used = [], set()
    for c in centers_z:
        ranked = sorted(((abs(v), f, 1 if v > 0 else -1) for f, v in zip(FEATURES, c)), reverse=True)
        strong = [(f, sgn) for a, f, sgn in ranked if a >= 0.5 and (f, sgn) in TRAITS]
        if not strong:
            name, desc, action = BALANCED
        else:
            name, desc, action = TRAITS[strong[0]]
            if name in used and len(strong) > 1:  # deux profils avec le même trait principal : on précise
                second = TRAITS[strong[1]]
                name, desc = f"{name} · {second[0].lower()}", f"{desc} {second[1]}"
        k = 2
        base = name
        while name in used:
            name, k = f"{base} ({k})", k + 1
        used.add(name)
        out.append((name, desc, action))
    return out


def _recommend(r: pd.Series, z: pd.Series, med: dict, profile: str, measure: dict | None, mae: float) -> list[dict]:
    out = []

    def fr(x: float, fmt: str) -> str:
        return format(x, fmt).replace(".", ",")

    if measure:
        above = measure["gap"] > 0
        out.append({
            "key": measure["key"], "title": measure["title"],
            "why": [f"Équilibre visé : {measure['target']} véhicules (demande de transport)",
                    f"Sans mesure dans {IMPACT_H} mois : {measure['without']} ({'+' if above else ''}{round(measure['gap'])} "
                    f"{'au-dessus' if above else 'en dessous'})",
                    *measure["factors"]],
            "impact": {"label": f"Parc dans {IMPACT_H} mois (modèle)", "without": measure["without"], "with": measure["with"],
                       "note": f"Équilibre visé {measure['target']} · marge d'erreur du modèle ±{fr(mae, '.0f')}"},
            "alternatives": measure["alternatives"],
            "score": 40 + 55 * measure["gain"] / med["max_gain"], "basis": "modèle d'impact (régression Ridge) + optimisation",
        })
    if r.non_conformite >= med["non_conformite"] + 8 or z.incidents >= 1.2:
        nc = int(r.non_compliant)
        out.append({
            "key": "controle", "title": "Campagne de contrôle ciblée",
            "why": [f"{fr(r.non_conformite, '.0f')} % non conformes (ville {fr(med['non_conformite'], '.0f')} %)",
                    f"{int(r.incidents)} signalement(s) en 90 jours"],
            "impact": {"label": "Véhicules à régulariser (registre)", "without": nc, "with": 0,
                       "note": f"≈ {max(1, math.ceil(nc / 25))} journée(s) d'agent"},
            "score": 40 + (r.non_conformite - med["non_conformite"]) + 10 * max(z.incidents, 0),
            "basis": "règle sur le registre et les signalements",
        })
    for o in out:
        o["score"] = int(max(5, min(99, round(o["score"]))))
        o["priority"] = "haute" if o["score"] >= 70 else "moyenne" if o["score"] >= 50 else "basse"
        o.update(fokontany=r.fokontany, quartier=r.quartier, arrondissement=r.arrondissement, profile=profile)
    return out


def decision_support(raw: pd.DataFrame, registry: dict[str, dict], incidents: dict[str, int],
                     growth3: dict[str, float], trend_acc: float | None = None) -> dict:
    f = zone_features(raw, registry, incidents, growth3)
    X = f[FEATURES].copy()
    X["saturation"] = np.log(X["saturation"].clip(lower=0.05))  # rapport : échelle logarithmique
    scaler = StandardScaler().fit(X)
    Z = pd.DataFrame(scaler.transform(X), columns=FEATURES)
    # Nombre de profils choisi entre 3 et 6 d'après le score de silhouette (séparation des groupes)
    best = None
    for k in range(3, min(7, len(f))):
        km_k = KMeans(n_clusters=k, n_init=20, random_state=0).fit(Z)
        sil_k = float(silhouette_score(Z, km_k.labels_))
        if best is None or sil_k > best[1] + 0.02:
            best = (km_k, sil_k)
    km, sil = best
    named = _name_clusters(km.cluster_centers_)
    f["profile"] = [named[c][0] for c in km.labels_]

    # Modèle d'impact : entraînement, puis meilleure mesure pour chaque fokontany
    impact = train_impact(_monthly(raw))
    cur = impact["current"].set_index("fokontany")
    k_ratio = float((cur.parc / cur.demande).median())
    measures = {fok: _model_measure(impact, row, k_ratio) for fok, row in cur.iterrows()}

    gains = [m["gain"] for m in measures.values() if m]
    med = {"non_conformite": float(f["non_conformite"].median()), "max_gain": max(gains) if gains else 1.0}
    recos = []
    for i, r in f.iterrows():
        recos += _recommend(r, Z.loc[i], med, r.profile, measures.get(r.fokontany), impact["metrics"]["mae"])
    recos.sort(key=lambda o: -o["score"])

    profiles = []
    for c, (name, desc, action) in enumerate(named):
        sub = f[f.profile == name]
        profiles.append({
            "key": f"p{c}", "name": name, "color": COLORS[c % len(COLORS)], "description": desc, "action": action,
            "count": int(len(sub)), "fokontany": sorted(sub.fokontany.tolist()),
            "means": {k: round(float(sub[k].mean()), 2) for k in FEATURES},
            "z": {k: round(float(v), 2) for k, v in zip(FEATURES, km.cluster_centers_[c])},
        })
    profiles.sort(key=lambda p: -p["count"])
    zones = [{
        "fokontany": r.fokontany, "quartier": r.quartier, "arrondissement": r.arrondissement, "profile": r.profile,
        "parc": int(r.parc), **{k: round(float(r[k]), 2) for k in FEATURES},
    } for _, r in f.iterrows()]
    return {
        "model": f"k-moyennes ({len(named)} profils, nombre choisi par silhouette) sur {len(FEATURES)} indicateurs standardisés",
        "silhouette": round(sil, 2),
        "features": FEATURE_LABELS, "profiles": profiles, "zones": zones, "recommendations": recos,
        "impact_model": {
            "name": "Régression Ridge (scikit-learn) sur l'historique mensuel des fokontany",
            "horizon_months": IMPACT_H, **impact["metrics"],
            "effect_per_entry": round(impact["effect"], 2),
            "growth_model": f"Forêt aléatoire, tendance juste {trend_acc:.0f} % au test" if trend_acc else None,
        },
    }
