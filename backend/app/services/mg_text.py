"""Préparation du texte malagasy pour la voix MMS-TTS-MLG.

Le modèle ne connaît que les lettres : les chiffres et symboles seraient ignorés en silence.
On écrit donc les nombres en toutes lettres (ordre malagasy : des unités vers les grands nombres,
ex. 125 = « dimy amby roapolo sy zato »), on remplace % et on passe en minuscules.
"""
import re
import unicodedata

# Mots français que le modèle laisse parfois passer : remplacés avant la voix (la réponse affichée ne change pas).
# Ordre important : expressions longues d'abord.
FR_TO_MG = [
    (r"cyclo[- ]?pousses?|pousse[- ]?pousses?|cyclos?", "posy-posy"),
    (r"tuk[- ]?tuks?|tricycles?( motoris[ée]s?)?|taxis?[- ]motos?", "bajaja"),
    (r"non[- ]conformes?", "tsy ara-dalàna"),
    (r"conformes?", "ara-dalàna"),
    (r"v[ée]hicul\w*(?:'ny)?", "fiara"),
    (r"conducteurs?|chauffeurs?", "mpitondra fiara"),
    (r"propri[ée]taires?", "tompon'ny fiara"),
    (r"autorisations?", "fahazoan-dàlana"),
    (r"patentes?", "patanty"),
    (r"certificats?( de capacit[ée])?", "taratasy fanamarinana"),
    (r"contr[ôo]les?", "fanaraha-maso"),
    (r"infractions?", "fandikan-dalàna"),
    (r"signalements?", "tatitra"),
    (r"anomalies?", "tsy fetezana"),
    (r"doublons?", "voasoratra indroa"),
    (r"registres?", "rejisitra"),
    (r"quartiers?|zones?", "faritra"),
    (r"pr[ée]visions?", "vinavina"),
    (r"mois", "volana"),
    (r"sans", "tsy misy"),
    (r"avec", "miaraka amin'ny"),
    (r"dont", "anisan'izany"),
    (r"et", "sy"),
    (r"nord", "avaratra"),
    (r"sud", "atsimo"),
    (r"est", "atsinanana"),
    (r"ouest", "andrefana"),
    (r"centre", "afovoany"),
]
ROMAN = {"I": "voalohany", "II": "faharoa", "III": "fahatelo", "IV": "fahefatra", "V": "fahadimy"}

UNITS = ["", "iray", "roa", "telo", "efatra", "dimy", "enina", "fito", "valo", "sivy"]
TENS = ["", "folo", "roapolo", "telopolo", "efapolo", "dimampolo", "enimpolo", "fitopolo", "valopolo", "sivifolo"]
HUNDREDS = ["", "zato", "roanjato", "telonjato", "efajato", "dimanjato", "eninjato", "fitonjato", "valonjato", "sivinjato"]
# 10^3 arivo, 10^4 alina, 10^5 hetsy : « roa arivo », « iray alina »
BIG = [(100_000, "hetsy"), (10_000, "alina"), (1_000, "arivo")]


def _below_100(n: int) -> str:
    u, t = n % 10, n // 10
    if t == 0:
        return UNITS[u]
    if u == 0:
        return TENS[t]
    unit = "iraika" if u == 1 else UNITS[u]
    return f"{unit} ambin'ny folo" if t == 1 else f"{unit} amby {TENS[t]}"


def number_mg(n: int) -> str:
    if n == 0:
        return "aotra"
    if n < 0:
        return "latsaka " + number_mg(-n)
    if n >= 1_000_000:
        m, rest = divmod(n, 1_000_000)
        head = number_mg(rest) + " sy " if rest else ""
        return f"{head}{number_mg(m)} tapitrisa"
    parts = []
    small = n % 1000
    if small % 100:
        parts.append(_below_100(small % 100))
    if small // 100:
        parts.append(HUNDREDS[small // 100])
    rest = n // 1000 * 1000
    for value, word in reversed(BIG):  # arivo, alina, hetsy
        digit = (rest // value) % 10
        if digit:
            parts.append(word if (value == 1000 and digit == 1) else f"{number_mg(digit)} {word}")
    return " sy ".join(parts)


def _decimal(m: re.Match) -> str:
    whole, frac = m.group(1), m.group(2)
    return f"{number_mg(int(whole))} faingo {' '.join(number_mg(int(c)) for c in frac)}"


def prepare(text: str) -> str:
    t = text.replace("\u202f", " ").replace("\xa0", " ")
    # Ankirihiry Nord II -> ankirihiry avaratra faharoa (chiffres romains seulement après un nom propre)
    t = re.sub(r"(?<=[A-Za-z]) (I{1,3}|IV|V)\b", lambda m: " " + ROMAN[m.group(1)], t)
    for pattern, mg in FR_TO_MG:
        t = re.sub(rf"\b(?:{pattern})\b", mg, t, flags=re.I)
    t = re.sub(r"(\d)[ .](?=\d{3}\b)", r"\1", t)            # 2 000 / 2.000 -> 2000
    t = re.sub(r"\s*%", " isan-jato", t)
    t = re.sub(r"(\d+)[,.](\d+)", _decimal, t)              # 1,4 -> iray faingo efatra
    t = re.sub(r"\d+", lambda m: number_mg(int(m.group())), t)
    t = re.sub(r"[^\w\s,.;:!?'-]", " ", t)                   # symboles, parenthèses, guillemets
    t = re.sub(r"\s+([,.;:!?])", r"\1", re.sub(r"\s+", " ", t))
    # accents retirés : le modèle MMS ne lit que les lettres de base
    t = "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
    return t.strip().lower()


# ---------------------------------------------------------------- texte affiché

_MD = [
    (r"\*\*\s*(.+?)\s*\*\*", r"\1"),      # **gras**
    (r"__\s*(.+?)\s*__", r"\1"),            # __gras__
    (r"(?<!\w)\*(?!\s)(.+?)(?<!\s)\*(?!\w)", r"\1"),  # *italique*
    (r"`([^`]*)`", r"\1"),                  # `code`
    (r"^\s*#{1,6}\s*", ""),                 # # titre
    (r"^\s*(?:[-*•]|\d+[.)])\s+", ""),      # puces et listes numérotées
]
_DISPLAY_MG = [
    (r"(?i)tuk[- ]?tuks?|tricycles?( motoris[ée]s?)?|taxis?[- ]motos?", "bajaja"),
    (r"(?i)cyclo[- ]?pousses?|pousse[- ]?pousses?", "posy-posy"),
    (r"(?<=[a-z]) Nord\b", " Avaratra"),
    (r"(?<=[a-z]) Sud\b", " Atsimo"),
    (r"(?i)v[ée]hicul\w*(?:'ny)?", "fiara"),
]


def _sub_all(t: str, rules) -> str:
    for pattern, repl in rules:
        t = re.sub(pattern, repl, t, flags=re.M)
    return t


def clean_display(text: str, malagasy: bool = False) -> str:
    """Texte brut pour l'interface : sans markdown ; en malagasy, sans les mots français les plus fréquents."""
    t = _sub_all(text or "", _MD).replace("**", "").replace("__", "")
    if malagasy:
        for pattern, repl in _DISPLAY_MG:
            t = re.sub(pattern, repl, t)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\s+([,.;:!?])", r"\1", t)
    return re.sub(r"\n{2,}", " ", t).replace("\n", " ").strip()
