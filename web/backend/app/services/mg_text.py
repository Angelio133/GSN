"""Préparation du texte malagasy pour la voix MMS-TTS-MLG.

Le modèle ne connaît que les lettres : les chiffres et symboles seraient ignorés en silence.
On écrit donc les nombres en toutes lettres (ordre malagasy : des unités vers les grands nombres,
ex. 125 = « dimy amby roapolo sy zato »), on remplace % et on passe en minuscules.
"""
import re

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
    t = text.replace(" ", " ").replace("\xa0", " ")
    t = re.sub(r"(\d)[ .](?=\d{3}\b)", r"\1", t)            # 2 000 / 2.000 -> 2000
    t = re.sub(r"\s*%", " isan-jato", t)
    t = re.sub(r"(\d+)[,.](\d+)", _decimal, t)              # 1,4 -> iray faingo efatra
    t = re.sub(r"\d+", lambda m: number_mg(int(m.group())), t)
    t = re.sub(r"[^\w\s,.;:!?'-]", " ", t)                   # symboles, parenthèses, guillemets
    t = re.sub(r"\s+([,.;:!?])", r"\1", re.sub(r"\s+", " ", t))
    return t.strip().lower()
