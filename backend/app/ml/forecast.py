"""Prévision du parc par fokontany et par type : modèle de l'équipe data (notebook UrbanFlow_501), industrialisé.

- Mêmes variables que le notebook (sans les flux du mois, qui contiennent la réponse : fuite de données).
- Cible : variation du parc au mois suivant ; parc prévu = parc actuel + variation prévue.
- Modèle retenu par l'équipe : Ridge (alpha = 1000) après normalisation.
- Horizons 1 à 12 mois : prévision récursive (chaque mois prévu sert de point de départ au suivant).
  Les indicateurs inconnus du futur reprennent la valeur du même mois l'année précédente (pluie, saison)
  ou la dernière valeur connue (indices urbains). La fourchette à 80 % vient des erreurs sur les
  12 derniers mois jamais vus à l'entraînement, élargie avec l'horizon (× racine de l'horizon).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.ml.pipeline import UrbanFlowRawPipeline

DATE, Y, CIBLE = "date_reference", "nombre_vehicules_actifs", "nombre_vehicules_actifs_futur"
KEY = ["fokontany", "type_vehicule"]
DERIVED = ["fleet_lag_1", "fleet_lag_2", "fleet_lag_3", "fleet_lag_6", "fleet_lag_12", "fleet_mean_3m",
           "fleet_mean_6m", "fleet_growth_3m", "fleet_growth_6m", "taux_croissance_precedent", CIBLE]
BASE_FEATS = [Y, "fleet_lag_1", "fleet_lag_2", "fleet_lag_3", "fleet_lag_6", "fleet_lag_12", "fleet_mean_3m",
              "fleet_mean_6m", "fleet_growth_3m", "fleet_growth_6m", "taux_croissance_precedent", "var_0", "var_1",
              "var_2", "var_moy3", "var_moy6", "var_std6", "ecart_moy3", "ecart_moy6", "tendance_12m", "is_bajaj",
              "mois_sin", "mois_cos", "pluie_x_bajaj", "niveau_pluviometrie_simule",
              "indice_activite_economique_simule", "indice_demande_transport_simule", "indice_densite_urbaine",
              "indice_activite_commerciale", "indice_accessibilite_routiere", "latitude_centre", "longitude_centre"]


def construire_features(d: pd.DataFrame) -> pd.DataFrame:
    """Reprise exacte de la fonction du notebook (section 7)."""
    d = d.sort_values(KEY + [DATE]).reset_index(drop=True)
    d1 = d.groupby(KEY)[Y].diff()
    grp = [d.fokontany, d.type_vehicule]
    d["var_0"] = d[Y] - d.fleet_lag_1
    d["var_1"] = d.fleet_lag_1 - d.fleet_lag_2
    d["var_2"] = d.fleet_lag_2 - d.fleet_lag_3
    d["var_moy3"] = d1.groupby(grp).transform(lambda s: s.rolling(3, min_periods=1).mean()).fillna(0)
    d["var_moy6"] = d1.groupby(grp).transform(lambda s: s.rolling(6, min_periods=1).mean()).fillna(0)
    d["var_std6"] = d1.groupby(grp).transform(lambda s: s.rolling(6, min_periods=2).std()).fillna(0)
    d["ecart_moy3"] = d[Y] - d.fleet_mean_3m
    d["ecart_moy6"] = d[Y] - d.fleet_mean_6m
    d["tendance_12m"] = (d[Y] - d.fleet_lag_12) / d.fleet_lag_12
    d["is_bajaj"] = (d.type_vehicule == "BAJAJA").astype(int)
    d["mois_sin"] = np.sin(2 * np.pi * d.mois / 12)
    d["mois_cos"] = np.cos(2 * np.pi * d.mois / 12)
    d["pluie_x_bajaj"] = d.niveau_pluviometrie_simule * d.is_bajaj
    return pd.concat([d, pd.get_dummies(d[["arrondissement", "saison"]], dtype=int)], axis=1)


def _prepare(raw: pd.DataFrame) -> pd.DataFrame:
    clean, _ = UrbanFlowRawPipeline().fit_transform_raw(raw.drop(columns=[c for c in DERIVED if c in raw.columns]))
    return clean


def _model():
    return make_pipeline(StandardScaler(), Ridge(alpha=1000))


def _metrics(y_true, y_pred, y_cur) -> dict:
    err = y_true - y_pred
    return {
        "mae": round(float(np.abs(err).mean()), 3),
        "mape_pct": round(float(np.mean(np.abs(err) / y_true) * 100), 3),
        "skill_vs_naive_pct": round(float((1 - (err ** 2).sum() / ((y_true - y_cur) ** 2).sum()) * 100), 1),
    }


def forecast(raw: pd.DataFrame, horizon: int = 12) -> dict:
    """raw : colonnes du jeu de l'équipe (date_reference, fokontany, type_vehicule, nombre_vehicules_actifs…)."""
    base = _prepare(raw)
    D = construire_features(base)
    feats = BASE_FEATS + sorted(c for c in D.columns if c.startswith(("arrondissement_", "saison_")))
    last = D[DATE].max()
    lab = D[D[DATE] < last].copy()
    lab["y_var"] = lab[CIBLE] - lab[Y]

    # Évaluation honnête : 12 derniers mois étiquetés jamais vus à l'entraînement
    test_start = last - pd.DateOffset(months=12)
    tr, te = lab[lab[DATE] < test_start], lab[lab[DATE] >= test_start]
    m = _model().fit(tr[feats], tr.y_var)
    pred_te = te[Y].values + m.predict(te[feats])
    metrics = _metrics(te[CIBLE].values, pred_te, te[Y].values)
    resid = te.y_var.values - m.predict(te[feats])
    q10, q90 = np.percentile(resid, [10, 90])

    # Modèle final sur toutes les données étiquetées, puis prévision récursive
    final = _model().fit(lab[feats], lab.y_var)
    work = base.drop(columns=[c for c in DERIVED if c in base.columns]).copy()
    steps = []
    for h in range(1, horizon + 1):
        cur = construire_features(_prepare(work))
        for c in feats:  # une modalité de saison absente du mois courant
            if c not in cur.columns:
                cur[c] = 0
        now = cur[cur[DATE] == cur[DATE].max()].copy()
        nxt_date = now[DATE].iloc[0] + pd.offsets.MonthBegin(1)
        now["pred"] = np.clip(now[Y] + final.predict(now[feats]), 0, None)
        spread = np.sqrt(h)
        steps.append(pd.DataFrame({
            "month": nxt_date, "fokontany": now.fokontany.values, "quartier": now.quartier.values,
            "arrondissement": now.arrondissement.values, "type": now.type_vehicule.str.lower().values,
            "pred": now.pred.values, "low": np.clip(now.pred + q10 * spread, 0, None).values,
            "high": (now.pred + q90 * spread).values,
        }))
        # Ligne du mois prévu, ajoutée au point de départ de l'itération suivante
        prev_year = work[work[DATE] == nxt_date - pd.DateOffset(years=1)].set_index(KEY)
        new = now[work.columns.intersection(now.columns)].copy()
        new[DATE] = nxt_date
        new["annee"], new["mois"] = nxt_date.year, nxt_date.month
        new[Y] = now.pred.values
        idx = new.set_index(KEY).index
        for c in ("niveau_pluviometrie_simule", "saison"):
            if c in prev_year.columns:
                new[c] = prev_year[c].reindex(idx).values
        for c in ("nouvelles_immatriculations", "autorisations_delivrees", "autorisations_expirees",
                  "vehicules_retires", "nombre_demandes_autorisation"):
            new[c] = 0  # inconnus du futur ; non utilisés par le modèle (fuite de données)
        work = pd.concat([work, new[work.columns]], ignore_index=True)

    out = pd.concat(steps, ignore_index=True)
    hist = (base.groupby([DATE, base.type_vehicule.str.lower()])[Y].sum().unstack(fill_value=0).reset_index())
    current = base[base[DATE] == last]
    return {
        "model": "Ridge (alpha = 1000) — modèle retenu par l'équipe data",
        "metrics": metrics,
        "last_month": last.date().isoformat(),
        "history": [{"month": r[DATE].date().isoformat(), "bajaja": int(r.get("bajaja", 0)),
                     "cyclo_pousse": int(r.get("cyclo_pousse", 0))} for _, r in hist.iterrows()],
        "current": [{"fokontany": r.fokontany, "quartier": r.quartier, "arrondissement": r.arrondissement,
                     "type": r.type_vehicule.lower(), "count": int(r.nombre_vehicules_actifs)} for r in current.itertuples()],
        "forecast": [{"month": r.month.date().isoformat(), "fokontany": r.fokontany, "quartier": r.quartier,
                      "arrondissement": r.arrondissement, "type": r.type, "pred": round(float(r.pred), 1),
                      "low": round(float(r.low), 1), "high": round(float(r.high), 1)} for r in out.itertuples()],
    }
