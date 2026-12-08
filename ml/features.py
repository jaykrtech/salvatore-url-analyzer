"""Python implementation of Salvatore's WHATWG feature contract."""
import re
from functools import lru_cache
from pathlib import Path

from ada_url import URL
from rapidfuzz.distance import Levenshtein

ROOT = Path(__file__).resolve().parents[1]
DOMAINS = frozenset(re.findall(r"^  '([^']+)':", (ROOT / 'src/constants/brands.ts').read_text(), re.M))
BRANDS = {d.split('.')[0] for d in DOMAINS}


def registry(file, declaration):
    source = (ROOT / file).read_text().split(declaration, 1)[1].split(']', 1)[0]
    return re.findall(r"'([^']+)'", source)


AUTH = set(registry('src/constants/authKeywords.ts', 'AUTH_KEYWORDS_ARRAY = ['))
TLDS = set(registry('src/constants/suspiciousTlds.ts', 'SUSPICIOUS_TLDS_ARRAY = ['))
SHORT = set(registry('src/constants/shorteners.ts', 'SHORTENERS = ['))
NAMES = registry('src/types/engine.ts', 'FEATURE_NAMES = [')
SUBS = str.maketrans(dict(re.findall(r"^  '(.)': '(.)'", (ROOT / 'src/constants/charSubstitutions.ts').read_text(), re.M)))
TRIM = '\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
TOKENS = re.compile(r'[/_=&?#.\-]+')
REDIRECT = ('next=', 'redirect=', 'url=', 'return=', 'goto=', 'redir=')


def units(s):
    return len(s) if s.isascii() else len(s.encode('utf-16-le', 'surrogatepass')) // 2


def normalize(url):
    s = url.strip(TRIM) if isinstance(url, str) else ''
    if units(s) > 2048:
        s = s.encode('utf-16-le', 'surrogatepass')[:4096].decode('utf-16-le', 'surrogatepass')
    return s if re.match(r'^(https?|ftp|file)://', s, re.I | re.ASCII) else 'https://' + s


@lru_cache(maxsize=65536)
def distance(root):
    return min(Levenshtein.distance(root, brand, score_cutoff=2) for brand in BRANDS)


def extract_features(url: str) -> list[float]:
    raw = normalize(url)
    try:
        # WHATWG converts unpaired UTF-16 surrogates to replacement characters.
        parsed = URL(raw.encode('utf-16-le', 'surrogatepass').decode('utf-16-le', 'replace'))
        host, protocol = parsed.hostname, parsed.protocol
        path, query = parsed.pathname.lower(), parsed.search.lower()
        parts = host.split('.')
        tld = parts.pop()
        root = parts.pop() if parts else ''
    except ValueError:
        host, protocol, path, query, parts, root, tld = raw, '', '', '', [], '', ''
    h = host.lower()
    letters = len(re.findall('[a-z]', h))
    ipv4 = bool(re.fullmatch(r'(?:[0-9]{1,3}\.){3}[0-9]{1,3}', h)) and all(
        str(int(part)) == part and int(part) <= 255 for part in h.split('.'))
    brand_check = root + '.' + tld not in DOMAINS
    deobfuscated = root.translate(SUBS)
    content = path + ' ' + query
    return [
        units(raw), units(host), units(path), units(query), len(parts), host.count('-'),
        len(re.findall('[0-9]', host)) / max(1, units(host)),
        len(re.findall('[aeiou]', h)) / max(1, letters), path[:-2].count('%'), int('@' in raw),
        int(protocol == 'http:'), int(ipv4), int(tld in TLDS), int(h in SHORT),
        int(any('.'.join(h.split('.')[i:]) in DOMAINS for i in range(len(h.split('.'))))),
        int(brand_check and any(s in BRANDS or s + '.' + tld in DOMAINS for s in parts)),
        int(brand_check and root != deobfuscated and deobfuscated in BRANDS),
        distance(root) if root and not ipv4 else 3,
        sum(t in AUTH for t in TOKENS.split(content.strip())),
        int(any(k in query for k in REDIRECT) and any(t in BRANDS for t in TOKENS.split(content))),
    ]
