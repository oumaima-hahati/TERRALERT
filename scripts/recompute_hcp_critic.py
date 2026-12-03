"""Recompute the experimental CRITIC score from reviewed HCP indicators."""
import json
import statistics as st
from pathlib import Path

def recompute(data):
    rows=data["profiles"]
    if len(rows)!=11: raise ValueError("Expected eleven commune profiles")
    names=["Age sensitivity","Disability","Precarious housing","Lack of running water"]
    cols=list(zip(*[[r["under15_pct"]+r["age60_pct"],r["disability_pct"],r["precarious_housing_pct"],r["no_piped_water_pct"]] for r in rows]))
    if not all(0<=v<=100 for c in cols for v in c): raise ValueError("Invalid percentages")
    z=[[(v-min(c))/(max(c)-min(c)) for v in c] for c in cols]
    info=[st.pstdev(a)*sum(1-st.correlation(a,b) for b in z) for a in z]
    weights=[v/sum(info) for v in info]
    for r,v,c in zip(rows,zip(*z),zip(*cols)):
        r["vulnerability_raw_baseline"]=round(st.mean(c),1)
        r["vulnerability"]=round(100*sum(a*b for a,b in zip(v,weights)),1)
        r["vulnerability_equal_normalized"]=round(100*st.mean(v),1)
    data["vulnerability_method"]={"version":"critic-v1","weights":dict(zip(names,weights)),"minima":dict(zip(names,map(min,cols))),"maxima":dict(zip(names,map(max,cols))),"reference":"11 monitored communes, RGPH 2024","doi":"10.1016/0305-0548(94)00059-H"}
    return data

if __name__=="__main__":
    p=Path(__file__).resolve().parents[1]/"data/hcp/profiles.json"
    data=recompute(json.loads(p.read_text(encoding="utf-8")))
    p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
