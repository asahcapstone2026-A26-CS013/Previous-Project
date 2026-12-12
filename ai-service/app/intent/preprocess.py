import re

SLANG_MAP: dict[str, str] = {
    "brp": "berapa",
    "brpa": "berapa",
    "hrg": "harga",
    "hrga": "harga",
    "yg": "yang",
    "dgn": "dengan",
    "sm": "sama",
    "msh": "masih",
    "skrg": "sekarang",
    "skg": "sekarang",
    "ga": "tidak",
    "gak": "tidak",
    "gk": "tidak",
    "tdk": "tidak",
    "blm": "belum",
    "udh": "sudah",
    "sdh": "sudah",
    "bgt": "banget",
    "bgts": "banget",
    "bisa": "bisa",
    "bs": "bisa",
    "antri": "antre",
    "antrian": "antrean",
    "po": "preorder",
    "pre-order": "preorder",
    "nyampe": "tiba",
    "sampe": "tiba",
    "dtg": "datang",
    "dmn": "dimana",
    "dmna": "dimana",
    "gmn": "bagaimana",
    "gimana": "bagaimana",
    "kpn": "kapan",
    "km": "kapal motor",
    "utk": "untuk",
    "buat": "untuk",
    "dlm": "dalam",
    "dr": "dari",
    "krn": "karena",
    "tp": "tapi",
    "tpi": "tapi",
    "jd": "jadi",
    "jdi": "jadi",
    "aja": "saja",
    "sj": "saja",
    "dong": "",
    "nih": "",
    "ya": "",
    "kak": "",
    "min": "admin",
    "sy": "saya",
    "gue": "saya",
    "gua": "saya",
    "gw": "saya",
    "tlong": "tolong",
    "tlg": "tolong",
}

_URL_RE = re.compile(r"https?://\S+|www\.\S+")
_NON_ALNUM_RE = re.compile(r"[^\w\s]", flags=re.UNICODE)
_MULTI_SPACE_RE = re.compile(r"\s+")


def normalize_text(raw: str) -> str:
    """Membersihkan dan menormalisasi singkatan/bahasa sehari-hari Indonesia secara deterministik."""
    text = raw.lower().strip()
    text = _URL_RE.sub(" ", text)
    text = text.replace("pre-order", "preorder")
    text = _NON_ALNUM_RE.sub(" ", text)
    tokens = []
    for token in text.split():
        mapped = SLANG_MAP.get(token, token)
        if mapped:
            tokens.append(mapped)
    return _MULTI_SPACE_RE.sub(" ", " ".join(tokens)).strip()
