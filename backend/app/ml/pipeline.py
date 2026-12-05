"""Pipeline de nettoyage du jeu mensuel « parc par fokontany » (travail de l'équipe data, notebook UrbanFlow_501).

Repris tel quel depuis le notebook, sans dépendance à Colab ni aux widgets :
noms de colonnes harmonisés, dates au 1er du mois, types de véhicules normalisés,
coordonnées et comptages imputés, doublons (fokontany, type, mois) fusionnés,
retards et moyennes glissantes recalculés sans fuite de données.
"""
import re
import numpy as np
import pandas as pd


class UrbanFlowRawPipeline:
    """
    Pipeline de nettoyage, normalisation et feature engineering
    pour des données brutes de parc de véhicules (ex. exports terrain / CSV bruts).
    """

    COLUMN_ALIASES = {
        "date": "date_reference",
        "date_obs": "date_reference",
        "mois_reference": "date_reference",
        "annee": "annee",
        "mois": "mois",
        "arrondissement": "arrondissement",
        "district": "arrondissement",
        "quartier": "quartier",
        "fokontany": "fokontany",
        "zone": "fokontany",
        "ville": "arrondissement",
        "lat": "latitude_centre",
        "latitude": "latitude_centre",
        "lon": "longitude_centre",
        "lng": "longitude_centre",
        "longitude": "longitude_centre",
        "type": "type_vehicule",
        "categorie_vehicule": "type_vehicule",
        "parc_actuel": "nombre_vehicules_actifs",
        "vehicules_actifs": "nombre_vehicules_actifs",
        "nb_vehicules_actifs": "nombre_vehicules_actifs",
        "parc_futur": "nombre_vehicules_actifs_futur",
        "immatriculations": "nouvelles_immatriculations",
        "autorisations_accordees": "autorisations_delivrees",
        "autorisations_echues": "autorisations_expirees",
        "retraits": "vehicules_retires",
        "demandes_autorisation": "nombre_demandes_autorisation",
        "pluie": "niveau_pluviometrie_simule",
        "pluviometrie": "niveau_pluviometrie_simule",
    }

    COUNT_COLS = [
        "nombre_vehicules_actifs",
        "nouvelles_immatriculations",
        "autorisations_delivrees",
        "autorisations_expirees",
        "vehicules_retires",
        "nombre_demandes_autorisation",
    ]

    DEFAULT_INDICES = {
        "niveau_pluviometrie_simule": 250.0,
        "indice_activite_economique_simule": 0.70,
        "indice_densite_urbaine": 0.78,
        "indice_activite_commerciale": 0.76,
        "indice_accessibilite_routiere": 0.81,
        "indice_demande_transport_simule": 0.59,
    }

    def __init__(self, key_cols=("fokontany", "type_vehicule"), date_col="date_reference", target_col="nombre_vehicules_actifs"):
        self.key_cols = list(key_cols)
        self.date_col = date_col
        self.target_col = target_col
        self.report_ = {}

    @staticmethod
    def _clean_text(val):
        if pd.isna(val):
            return np.nan
        s = re.sub(r"\s+", " ", str(val).strip())
        return s if s else np.nan

    @staticmethod
    def _normalize_vehicle_type(val):
        if pd.isna(val):
            return "INCONNU"
        s = re.sub(r"[\s\-]+", "_", str(val).strip().upper())
        mapping = {
            "BAJAJ": "BAJAJA",
            "BAJAJA": "BAJAJA",
            "CYCLO": "CYCLO_POUSSE",
            "CYCLO_POUSSE": "CYCLO_POUSSE",
            "CYCLOPOUSSE": "CYCLO_POUSSE",
        }
        return mapping.get(s, s)

    @staticmethod
    def _infer_season(month_series):
        def _m(m):
            if pd.isna(m):
                return "Normale"
            m = int(m)
            if m in (12, 1, 2, 3):
                return "Pluies_Cyclonique"
            if m in (4, 5):
                return "Transition_Post_Pluies"
            if m in (6, 7, 8, 9):
                return "Sec_Alize"
            return "Transition_Chaud_Sec"
        return month_series.apply(_m)

    def _standardize_columns(self, df):
        df = df.copy()
        cleaned_names = {}
        for col in df.columns:
            norm = re.sub(r"[^a-z0-9]+", "_", col.strip().lower()).strip("_")
            cleaned_names[col] = self.COLUMN_ALIASES.get(norm, norm)
        # Évite les doublons de noms après renommage en gardant la première colonne non nulle
        out = pd.DataFrame(index=df.index)
        for old_col, new_col in cleaned_names.items():
            if new_col not in out.columns:
                out[new_col] = df[old_col]
            else:
                out[new_col] = out[new_col].combine_first(df[old_col])
        return out

    def fit_transform_raw(self, raw_df: pd.DataFrame):
        """
        Nettoie des données brutes et retourne (clean_df, report_dict).
        """
        initial_rows = len(raw_df)
        df = self._standardize_columns(raw_df)

        # 1. Dates : normalisation au 1er du mois (cohérent avec date_reference mensuelle)
        if self.date_col not in df.columns and {"annee", "mois"}.issubset(df.columns):
            df[self.date_col] = pd.to_datetime(
                dict(year=df["annee"], month=df["mois"], day=1), errors="coerce"
            )
        else:
            df[self.date_col] = pd.to_datetime(df[self.date_col], errors="coerce")

        invalid_dates = int(df[self.date_col].isna().sum())
        df = df.dropna(subset=[self.date_col]).copy()
        df[self.date_col] = df[self.date_col].dt.to_period("M").dt.to_timestamp()

        df["annee"] = df[self.date_col].dt.year
        df["mois"] = df[self.date_col].dt.month

        # 2. Normalisation des colonnes géographiques & type de véhicule
        for geo_col in ["arrondissement", "quartier", "fokontany"]:
            if geo_col not in df.columns:
                df[geo_col] = "Non_specifie"
            df[geo_col] = df[geo_col].apply(self._clean_text).fillna("Non_specifie")

        if "type_vehicule" not in df.columns:
            df["type_vehicule"] = "BAJAJA"
        df["type_vehicule"] = df["type_vehicule"].apply(self._normalize_vehicle_type)

        # 3. Coordonnées géographiques : imputation par fokontany puis moyenne globale
        for coord, fallback in [("latitude_centre", -18.1492), ("longitude_centre", 49.4023)]:
            if coord not in df.columns:
                df[coord] = fallback
            df[coord] = pd.to_numeric(df[coord], errors="coerce")
            med_fok = df.groupby("fokontany")[coord].transform("median")
            df[coord] = df[coord].fillna(med_fok).fillna(df[coord].median()).fillna(fallback)

        # 4. Colonnes numériques de comptage : conversion, valeurs négatives -> 0, imputation par série
        neg_fixed = 0
        for col in self.COUNT_COLS:
            if col not in df.columns:
                df[col] = 0
            df[col] = pd.to_numeric(df[col], errors="coerce")
            neg_mask = df[col] < 0
            neg_fixed += int(neg_mask.sum())
            df.loc[neg_mask, col] = 0
            grp_med = df.groupby(self.key_cols)[col].transform("median")
            df[col] = df[col].fillna(grp_med).fillna(0)

        # 5. Saison & indices environnementaux / urbains
        if "saison" not in df.columns:
            df["saison"] = self._infer_season(df["mois"])
        else:
            df["saison"] = df["saison"].apply(self._clean_text)
            missing_saison = df["saison"].isna()
            df.loc[missing_saison, "saison"] = self._infer_season(df.loc[missing_saison, "mois"])

        for col, default_val in self.DEFAULT_INDICES.items():
            if col not in df.columns:
                df[col] = default_val
            df[col] = pd.to_numeric(df[col], errors="coerce")
            grp_mean = df.groupby(self.key_cols)[col].transform("mean")
            df[col] = df[col].fillna(grp_mean).fillna(default_val)

        # 6. Dédoublonnage sur (fokontany, type_vehicule, date_reference)
        before_dedup = len(df)
        df = df.sort_values(self.key_cols + [self.date_col]).reset_index(drop=True)
        agg_dict = {c: "first" for c in df.columns if c not in self.key_cols + [self.date_col]}
        for c in self.COUNT_COLS:
            if c in agg_dict:
                agg_dict[c] = "max"
        df = df.groupby(self.key_cols + [self.date_col], as_index=False).agg(agg_dict)
        duplicates_removed = before_dedup - len(df)

        # 7. Reconstruction des retards (lags), moyennes glissantes et variations sans fuite
        g = df.groupby(self.key_cols)[self.target_col]
        if "fleet_lag_1" not in df.columns or df["fleet_lag_1"].isna().any():
            df["fleet_lag_1"] = g.shift(1).fillna(df[self.target_col])
        if "fleet_lag_2" not in df.columns or df["fleet_lag_2"].isna().any():
            df["fleet_lag_2"] = g.shift(2).fillna(df["fleet_lag_1"])
        if "fleet_lag_3" not in df.columns or df["fleet_lag_3"].isna().any():
            df["fleet_lag_3"] = g.shift(3).fillna(df["fleet_lag_2"])
        if "fleet_lag_6" not in df.columns or df["fleet_lag_6"].isna().any():
            df["fleet_lag_6"] = g.shift(6).fillna(df["fleet_lag_3"])
        if "fleet_lag_12" not in df.columns or df["fleet_lag_12"].isna().any():
            df["fleet_lag_12"] = g.shift(12).fillna(df["fleet_lag_6"])

        if "fleet_mean_3m" not in df.columns or df["fleet_mean_3m"].isna().any():
            df["fleet_mean_3m"] = g.transform(lambda s: s.rolling(3, min_periods=1).mean())
        if "fleet_mean_6m" not in df.columns or df["fleet_mean_6m"].isna().any():
            df["fleet_mean_6m"] = g.transform(lambda s: s.rolling(6, min_periods=1).mean())

        df["fleet_growth_3m"] = np.where(
            df["fleet_lag_3"] > 0, (df[self.target_col] - df["fleet_lag_3"]) / df["fleet_lag_3"], 0.0
        )
        df["fleet_growth_6m"] = np.where(
            df["fleet_lag_6"] > 0, (df[self.target_col] - df["fleet_lag_6"]) / df["fleet_lag_6"], 0.0
        )
        df["taux_croissance_precedent"] = np.where(
            df["fleet_lag_1"] > 0, (df[self.target_col] - df["fleet_lag_1"]) / df["fleet_lag_1"], 0.0
        )

        # Cible future : si absente dans un export brut, on la déduit du mois suivant (t+1)
        if "nombre_vehicules_actifs_futur" not in df.columns:
            df["nombre_vehicules_actifs_futur"] = g.shift(-1).fillna(df[self.target_col])

        self.report_ = {
            "lignes_brutes": initial_rows,
            "dates_invalides_supprimees": invalid_dates,
            "doublons_fusionnes": duplicates_removed,
            "valeurs_negatives_corrigees": neg_fixed,
            "lignes_propres": len(df),
            "series_detectees": int(df.groupby(self.key_cols).ngroups),
            "periode": f"{df[self.date_col].min().strftime('%Y-%m')} -> {df[self.date_col].max().strftime('%Y-%m')}",
        }
        return df, self.report_

def load_clean(path: str) -> tuple[pd.DataFrame, dict]:
    """Lit un CSV brut et renvoie (données propres, rapport de nettoyage)."""
    return UrbanFlowRawPipeline().fit_transform_raw(pd.read_csv(path))
