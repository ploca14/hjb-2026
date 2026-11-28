"""Aggregate-only analysis for docs/ux/day-in-life.md. No patient identifiers are printed.
Usage: python3 -I analyze.py <path to 07-rt-careflow>"""
import csv, re, sys, statistics as st
from datetime import datetime, date, timedelta
from collections import Counter, defaultdict
root = sys.argv[1]
F = "%m/%d/%Y %I:%M:%S %p"
rows = list(csv.DictReader(open(f"{root}/6. pacienti LU/PatientActivity.csv", encoding="utf-8-sig")))
print("events", len(rows))
for r in rows:
    for k in ("AppointmentDateTime", "ActivityStartDateTime", "ActivityEndDateTime"):
        r[k] = datetime.strptime(r[k], F) if r[k] else None
print("dates", min(r["AppointmentDateTime"] for r in rows).date(), max(r["AppointmentDateTime"] for r in rows).date())
print("rows with actual start", sum(1 for r in rows if r["ActivityStartDateTime"]), "status x has start", Counter((r["AppointmentStatus"], bool(r["ActivityStartDateTime"])) for r in rows))
print("status", Counter(r["AppointmentStatus"] for r in rows))
print("activity", Counter(r["ActivityNameENU"] for r in rows).most_common())
print("machines", Counter(r["MachineId"] for r in rows))
print("oncologists", len({r["ctrPrimaryOncologistSer"] for r in rows}), "patients", len({r["DimPatientID"] for r in rows}))
days = defaultdict(list)
for r in rows: days[(r["ActivityStartDateTime"] or r["AppointmentDateTime"]).date()].append(r)
print("days", len(days), "weekdays", Counter(d.strftime("%a") for d in days))
def hm(d): return d.hour + d.minute / 60
per = defaultdict(list)
for d, rs in days.items():
    for m in {r["MachineId"] for r in rs}:
        x = [r for r in rs if r["MachineId"] == m and r["ActivityStartDateTime"]]
        if not x: continue
        per[m].append((len(x), min(r["ActivityStartDateTime"] for r in x), max((r["ActivityEndDateTime"] or r["ActivityStartDateTime"]) for r in x)))
f = lambda h: f"{int(h)}:{int(round((h%1)*60)):02d}"
for m, v in sorted(per.items()):
    print(m, "events/day median", st.median(a for a,_,_ in v), "first median", f(st.median(hm(b) for _,b,_ in v)), "last median", f(st.median(hm(c) for _,_,c in v)))
allday = defaultdict(int)
for d, rs in days.items(): allday[d] = len(rs)
print("events/day all machines: median", st.median(allday.values()), "min", min(allday.values()), "max", max(allday.values()))
dur = defaultdict(list); delay = defaultdict(list)
for r in rows:
    if r["ActivityStartDateTime"] and r["ActivityEndDateTime"]:
        dur[r["ActivityNameENU"]].append((r["ActivityEndDateTime"] - r["ActivityStartDateTime"]).total_seconds() / 60)
    if r["ActivityStartDateTime"]:
        delay[r["ActivityNameENU"]].append((r["ActivityStartDateTime"] - r["AppointmentDateTime"]).total_seconds() / 60)
for a in dur: print("dur", a, len(dur[a]), "median min", round(st.median(dur[a]),1), "p90", round(sorted(dur[a])[int(.9*len(dur[a]))-1],1))
d = [x for v in delay.values() for x in v]
print("delay vs appt: median", round(st.median(d),1), "p10", round(sorted(d)[int(.1*len(d))],1), "p90", round(sorted(d)[int(.9*len(d))],1), "late>10min", round(100*sum(x>10 for x in d)/len(d),1), "%", "early>10", round(100*sum(x<-10 for x in d)/len(d),1), "%")
dd = [x for r in rows if r["ActivityNameENU"] == "2_Daily Treatment" and r["ActivityStartDateTime"] for x in [(r["ActivityStartDateTime"] - r["AppointmentDateTime"]).total_seconds() / 60] if abs(x) < 180]
print("daily treatment delay (|d|<180 min) n", len(dd), "median", round(st.median(dd),1), "late>10", round(100*sum(x>10 for x in dd)/len(dd),1), "late>30", round(100*sum(x>30 for x in dd)/len(dd),1), "early>10", round(100*sum(x<-10 for x in dd)/len(dd),1))
print("far-off pairs |d|>=180:", sum(1 for x in d if abs(x) >= 180), "of", len(d))
lu4 = Counter((r["ActivityStartDateTime"].date(), r["ActivityStartDateTime"].hour >= 13) for r in rows if r["MachineId"] == "TrueBeam_LU4" and r["ActivityStartDateTime"]); print("LU4 (date, afternoon) counts", sorted(lu4.items())[:12])
hrs = Counter(r["AppointmentDateTime"].hour for r in rows); print("appointments by hour", sorted(hrs.items()))
print("distinct appt slots/day median", st.median(len({r['AppointmentDateTime'] for r in rs}) for rs in days.values()))
# --- legacy series (aggregates only)
s = open(f"{root}/2. migrace do mssql/Naplneni sérií.txt", encoding="utf-8").read()
tup = re.findall(r"\((\d+), (\d+), N'[^']*', (\w+), SYSDATETIME\(\), (\w+), SYSDATETIME\(\), (NULL|'[0-9-]+'), (NULL|'[0-9-]+'), (\w+), SYSDATETIME\(\), (\d), (\d), (?:N'[^']*'|NULL), '([0-9: -]+)'\)", s)
print("series parsed", len(tup))
D = lambda x: None if x == "NULL" else date.fromisoformat(x.strip("'"))
def wd(a, b):  # working days between
    n = 0
    while a < b:
        a += timedelta(1); n += a.weekday() < 5
    return n
ser = [dict(lek=t[3], zah=D(t[4]), zak=D(t[5]), fyz=t[6], arch=t[7], cr=datetime.fromisoformat(t[9]).date()) for t in tup]
print("archived", sum(s_["arch"] == "1" for s_ in ser), "open", sum(s_["arch"] == "0" for s_ in ser))
op = [s_ for s_ in ser if s_["arch"] == "0"]
print("open: no contouring physician", sum(s_["lek"] == "NULL" for s_ in op), "no zakresleni", sum(s_["zak"] is None for s_ in op), "zakr but no planner", sum(1 for s_ in op if s_["zak"] and s_["fyz"] == "NULL"), "no start date", sum(s_["zah"] is None for s_ in op))
print("open series per physician (contour) top", Counter(s_["lek"] for s_ in op if s_["lek"] != "NULL").most_common(3), "per planner top", Counter(s_["fyz"] for s_ in op if s_["fyz"] != "NULL").most_common(3))
for name, a, b in (("created->zakresleni", "cr", "zak"), ("zakresleni->start", "zak", "zah"), ("created->start", "cr", "zah")):
    v = [wd(s_[a], s_[b]) for s_ in ser if s_[a] and s_[b] and s_[b] >= s_[a]]
    neg = sum(1 for s_ in ser if s_[a] and s_[b] and s_[b] < s_[a])
    print(name, "n", len(v), "median wd", st.median(v), "p90", sorted(v)[int(.9*len(v))-1], "max", max(v), "negative", neg)
print("created range", min(s_["cr"] for s_ in ser), max(s_["cr"] for s_ in ser), "created per weekday", Counter(s_["cr"].strftime("%a") for s_ in ser))
# R&V rule: preceding working day of start; share of starts on Monday
print("starts by weekday", Counter(s_["zah"].strftime("%a") for s_ in ser if s_["zah"]))
