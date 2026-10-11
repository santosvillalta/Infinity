import os
BS = chr(92)
PREFIX = BS + BS + "?" + BS
def _lp(p):
    a = os.path.abspath(p)
    return a if a.startswith(PREFIX) or len(a) < 240 else PREFIX + a
def rw(p, fn):
    p = _lp(p)
    s = open(p, "rb").read().decode("utf-8"); crlf = "\r\n" in s; s = s.replace("\r\n", "\n")
    s2 = fn(s)
    if crlf: s2 = s2.replace("\n", "\r\n")
    open(p, "wb").write(s2.encode("utf-8")); print("ok", p[-70:])
def edit(p, pairs):
    def fn(s):
        for o, n in pairs:
            assert s.count(o) == 1, (p, s.count(o), o[:90]); s = s.replace(o, n)
        return s
    rw(p, fn)
