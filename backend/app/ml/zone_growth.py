"""Hausse ou baisse du parc par zone : forêt aléatoire (Random Forest), modèle simple et explicable.

Question posée : « dans h mois (1, 3 ou 6), le parc de ce fokontany va-t-il monter, rester stable ou baisser ? »
- Une ligne = un fokontany, un type de véhicule, un mois t.
- Variables connues au mois t : parc, variations récentes, flux moyens des 3 derniers mois (entrées, retraits,
  demandes, expirations), variation du même moment l'an dernier (saisonnalité), indices urbains, pluie, mois.
- Cible : variation du parc en % entre t et t + h (prédiction directe, un modèle par horizon).
- Évaluation honnête : les 12 derniers mois de cibles ne sont jamais vus à l'entraînement ; comparaison avec
  deux références naïves (« rien ne change » et « la tendance récente continue »).
- Tendance : hausse si la variation prévue dépasse le seuil de l'horizon, baisse si elle est sous -seuil, sinon stable.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

DATE, Y = "date_reference", "nombre_vehicules_actifs"
KEY = ["fokontany", "type_vehicule"]
HORIZONS = (1, 3, 6)
THRESHOLD = {1: 1.0, 3: 2.0, 6: 3.0}  # % : en dessous, la variation est considérée comme stable

LABELS = {
    "parc": "Parc actuel",
    "var_1m": "Variation du dernier mois",
    "var_3m": "Variation sur 3 mois",
    "var_6m": "Variation sur 6 mois",
    "tendance_12m_pct": "Tendance sur 12 mois",
    "entrees_3m": "Nouvelles immatriculations (moy. 3 mois)",
    "retraits_3m": "Véhicules retirés (moy. 3 mois)",
    "demandes_3m": "Demandes d'autorisation (moy. 3 mois)",
    "expirations_3m": "Autorisations expirées (moy. 3 mois)",
    "solde_3m": "Solde entrées − retraits (3 mois)",
    "saison_an_dernier_pct": "Même période l'an dernier",
    "indice_demande_transport_simule": "Demande de transport",
    "indice_densite_urbaine": "Densité urbaine",
    "indice_activite_commerciale": "Activité commerciale",
    "indice_accessibilite_routiere": "Accessibilité routière",
    "indice_activite_economique_simule": "Activité économique",
    "niveau_pluviometrie_simule": "Pluviométrie",
    "cible_sin": "Mois visé (saison)",
    "cible_cos": "Mois visé (saison)",
    "bajaja": "Type de véhicule",
}
FLOWS = [("nouvelles_immatriculations", "entrees_3m"), ("vehicules_retires", "retraits_3m"),
         ("nombre_demandes_autorisation", "demandes_3m"), ("autorisations_expirees", "expirations_3m")]
INDICES = ["indice_demande_transport_simule", "indice_densite_urbaine", "indice_activite_commerciale",
           "indice_accessibilite_routiere", "indice_activite_economique_simule", "niveau_pluviometrie_simule"]


def _prepare(raw: pd.DataFrame) -> pd.DataFrame:
    d = raw.copy()
    d[DATE] = pd.to_datetime(d[DATE])
    d["type_vehicule"] = d["type_vehicule"].str.upper()
    for c in [Y, *[f for f, _ in FLOWS], *INDICES]:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    return d.sort_values(KEY + [DATE]).reset_index(drop=True)


def _features(d: pd.DataFrame, h: int) -> pd.DataFrame:
    g = d.groupby(KEY)[Y]
    X = pd.DataFrame(index=d.index)
    X["parc"] = d[Y]
    for k in (1, 3, 6):
        X[f"var_{k}m"] = d[Y] - g.shift(k)
    X["tendance_12m_pct"] = (d[Y] - g.shift(12)) / g.shift(12) * 100
    for col, name in FLOWS:
        X[name] = d.groupby(KEY)[col].transform(lambda s: s.rolling(3, min_periods=1).mean())
    X["solde_3m"] = X.entrees_3m - X.retraits_3m
    # Ce qui s'est passé l'an dernier entre le mois t-12 et le mois t-12+h (connu au mois t)
    X["saison_an_dernier_pct"] = (g.shift(12 - h) - g.shift(12)) / g.shift(12) * 100
    for c in INDICES:
        X[c] = d[c]
    target_month = (d[DATE].dt.month + h - 1) % 12 + 1
    X["cible_sin"] = np.sin(2 * np.pi * target_month / 12)
    X["cible_cos"] = np.cos(2 * np.pi * target_month / 12)
    X["bajaja"] = (d.type_vehicule == "BAJAJA").astype(int)
    return X.replace([np.inf, -np.inf], np.nan)


def _model() -> RandomForestRegressor:
    return RandomForestRegressor(n_estimators=300, max_depth=8, min_samples_leaf=5, random_state=0, n_jobs=-1)


def _trend(pct: np.ndarray, th: float) -> np.ndarray:
    return np.where(pct >= th, "hausse", np.where(pct <= -th, "baisse", "stable"))


def _one_horizon(d: pd.DataFrame, h: int) -> dict:
    X = _features(d, h)
    g = d.groupby(KEY)[Y]
    target = (g.shift(-h) - d[Y]) / d[Y] * 100
    last = d[DATE].max()
    labelled = X.notna().all(axis=1) & target.notna()
    target_date = d[DATE] + pd.DateOffset(months=h)
    cut = last - pd.DateOffset(months=12)
    tr, te = labelled & (target_date < cut), labelled & (target_date >= cut)

    # Évaluation sur les 12 derniers mois jamais vus
    m = _model().fit(X[tr], target[tr])
    p, y, cur = m.predict(X[te]), target[te].values, d.loc[te, Y].values
    recent = (X.loc[te, f"var_{h}m"] / (cur - X.loc[te, f"var_{h}m"]) * 100).values  # la tendance continue
    th = THRESHOLD[h]

    def mae(pred_pct):
        return round(float(np.mean(np.abs((pred_pct - y) / 100 * cur))), 2)

    def acc(pred_pct):
        return round(float(np.mean(_trend(pred_pct, th) == _trend(y, th)) * 100), 1)

    metrics = {
        "test_rows": int(te.sum()), "train_rows": int(tr.sum()),
        "mae_vehicles": mae(p), "mae_no_change": mae(np.zeros_like(y)), "mae_recent_trend": mae(recent),
        "trend_accuracy_pct": acc(p), "trend_accuracy_no_change_pct": acc(np.zeros_like(y)),
        "trend_accuracy_recent_pct": acc(recent),
    }

    # Modèle final sur toutes les lignes étiquetées, prévision depuis le dernier mois
    final = _model().fit(X[labelled], target[labelled])
    now = (d[DATE] == last) & X.notna().all(axis=1)
    pct = final.predict(X[now])
    rows = d[now]
    importances = pd.Series(final.feature_importances_, index=X.columns)
    importances = importances.groupby(lambda c: LABELS.get(c, c)).sum().sort_values(ascending=False)
    zones = [{
        "fokontany": r.fokontany, "quartier": r.quartier, "arrondissement": r.arrondissement,
        "type": r.type_vehicule.lower(), "current": int(r[Y]),
        "pred": round(float(r[Y] * (1 + v / 100)), 1), "pct": round(float(v), 2), "trend": str(t),
    } for (_, r), v, t in zip(rows.iterrows(), pct, _trend(pct, th))]
    return {
        "horizon": h, "threshold_pct": th,
        "target_month": (last + pd.DateOffset(months=h)).date().isoformat(),
        "metrics": metrics,
        "importances": [{"label": k, "weight": round(float(v), 3)} for k, v in importances.head(8).items()],
        "zones": zones,
    }


def zone_growth(raw: pd.DataFrame) -> dict:
    d = _prepare(raw)
    last = d[DATE].max()
    hist_from = last - pd.DateOffset(months=11)
    hist = d[d[DATE] >= hist_from]
    history = {f"{f}|{t.lower()}": grp.sort_values(DATE)[Y].astype(int).tolist()
               for (f, t), grp in hist.groupby(KEY)}
    return {
        "model": "Forêt aléatoire (Random Forest, 300 arbres, profondeur 8), un modèle par horizon",
        "last_month": last.date().isoformat(),
        "history_months": [m.date().isoformat() for m in sorted(hist[DATE].unique())],
        "history": history,
        "horizons": {str(h): _one_horizon(d, h) for h in HORIZONS},
    }
