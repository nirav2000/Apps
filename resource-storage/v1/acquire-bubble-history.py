"""Bubble Lab private research snapshots. No public dataset artifacts.
Use original public download endpoints, keep bytes only in owner R2.
No unknown vintage is eligible for replay. Source-level failures are recorded.
"""
import csv, datetime as dt, hashlib, importlib.util, json, math, pathlib, tempfile, urllib.request, urllib.error, calendar, sys
from openpyxl import load_workbook
import xlrd

BOE="https://www.bankofengland.co.uk/-/media/boe/files/statistics/research-datasets/a-millennium-of-macroeconomic-data-for-the-uk.xlsx"
SHILLER="https://www.econ.yale.edu/~shiller/data/ie_data.xls"
FRED={
 "GDPC1":("Real GDP","Billions of chained 2017 dollars","quarterly","BEA"),
 "GDP":("Nominal GDP","Billions of dollars","quarterly","BEA"),
 "UNRATE":("Unemployment rate","Percent","monthly","BLS"),
 "CPIAUCNS":("Consumer price index (not seasonally adjusted)","Index 1982-84=100","monthly","BLS"),
 "INDPRO":("Industrial production","Index 2017=100","monthly","Federal Reserve Board"),
 "FEDFUNDS":("Effective federal funds rate","Percent","monthly","Federal Reserve Board"),
 "GS10":("10-year Treasury yield","Percent","monthly","Federal Reserve Board"),
 "PSAVERT":("Personal saving rate","Percent","monthly","BEA"),
 "PCEC96":("Real personal consumption expenditures","Billions of chained 2017 dollars","monthly","BEA"),
 "DSPIC96":("Real disposable personal income","Billions of chained 2017 dollars","monthly","BEA"),
 "HOUST":("Housing starts","Thousands, seasonally adjusted annual rate","monthly","Census / HUD"),
 "BUSLOANS":("Commercial and industrial bank loans","Billions of dollars","weekly","Federal Reserve Board"),
}
def now():return dt.datetime.now(dt.timezone.utc).isoformat()
def fetch(url,path,maxsize=65*1024*1024):
    req=urllib.request.Request(url,headers={"User-Agent":"Bubble Lab personal historical research"})
    n=0;h=hashlib.sha256()
    with urllib.request.urlopen(req,timeout=65) as r,path.open("xb") as f:
        if not r.geturl().startswith("https://"):raise ValueError("Non-HTTPS redirect")
        while chunk:=r.read(1024*1024):
            n+=len(chunk)
            if n>maxsize:raise ValueError("Unexpected response size")
            f.write(chunk);h.update(chunk)
    return h.hexdigest()
def numeric(x):
    return x if isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) else None
def dump(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"),allow_nan=False))
def shiller(root):
    path=root/"shiller.xls";sha=fetch(SHILLER,path,20*1024*1024)
    b=xlrd.open_workbook(path);s=b.sheet_by_name("Data")
    header=None
    for i in range(min(s.nrows,30)):
        r=[str(x).strip().lower() for x in s.row_values(i)]
        if {"date","p","d","e","cpi"}.issubset(r):header=i;break
    if header is None:raise ValueError("Shiller header not recognized")
    idx={k:r.index(k) for k in ("date","p","d","e","cpi")}
    rows=[];seen=set()
    for i in range(header+1,s.nrows):
        r=s.row_values(i);v=numeric(r[idx["date"]])
        if v is None:continue
        year=int(v);month=round((v-year)*100)
        if not (1871<=year<=2100 and 1<=month<=12):continue
        date=f"{year:04d}-{month:02d}-{calendar.monthrange(year,month)[1]:02d}"
        if date in seen:raise ValueError("Duplicate Shiller month")
        seen.add(date)
        row=[date,*[numeric(r[idx[k]]) for k in ("p","d","e","cpi")]]
        if row[1] is not None and row[1]>0:rows.append(row)
    if len(rows)<1500 or not rows[0][0].startswith("1871-"):raise ValueError("Incomplete Shiller data")
    meta={"source":"Robert J. Shiller, US Stock Markets 1871-present","sourceUrl":"https://www.econ.yale.edu/~shiller/data.htm","download":SHILLER,"country":"USA","frequency":"monthly","retrieved":now(),"rawSha256":sha,"publicationDate":None,"revisionDate":None,"license":"Author's public research download; no general redistribution licence verified. Owner-only personal research; no public redistribution. Underlying rights retained.","quality":"Retrospective compiled monthly averages; dividends and earnings interpolated from quarterly/annual totals; early CPI spliced; not point-in-time.","columns":["date","price","dividendAnnual","earningsAnnual","cpi"],"rows":rows}
    dump(root/"shiller.json",meta)
    return {"source":"Shiller","status":"normalized","start":rows[0][0],"end":rows[-1][0],"count":len(rows),"sha":sha,"license":meta["license"],"quality":meta["quality"]}
def boe(root):
    p=root/"boe-millennium.xlsx";sha=fetch(BOE,p,65*1024*1024)
    b=load_workbook(p,read_only=True,data_only=True);sheets=[]
    # Inventory only. The workbook uses multiple historical definitions and
    # third-party series; do not infer variable names or units from cell offsets.
    for w in b.worksheets:
        preview=[]
        for r in w.iter_rows(min_row=1,max_row=12,max_col=min(w.max_column or 1,100),values_only=True):
            preview.append([str(v)[:180] if v is not None else None for v in r])
        sheets.append({"name":w.title,"rows":w.max_row,"columns":w.max_column,"headerPreview":preview})
    b.close()
    meta={"source":"Bank of England, A millennium of macroeconomic data, v3.1","sourceUrl":"https://www.bankofengland.co.uk/statistics/research-datasets","download":BOE,"country":"GBR","retrieved":now(),"rawSha256":sha,"license":"Bank of England copyright; third-party source rights may differ. Private original research copy only; no public redistribution or blanket licensing.","quality":"Retrospective heterogeneous historical estimates. Workbook inventory only; column-by-column definition and rights audit before quantitative integration.","sheets":sheets}
    dump(root/"boe-register.json",meta)
    return {"source":"BoE Millennium","status":"raw workbook inventoried","sheets":len(sheets),"sha":sha,"license":meta["license"],"quality":meta["quality"]}
def fred(root):
    series=[];fail=[]
    for sid,(name,unit,freq,agency) in FRED.items():
        p=root/("fred-"+sid+".csv")
        try:
            sha=fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id="+sid,p,6*1024*1024)
            rows=[]
            with p.open(encoding="utf-8-sig",newline="") as f:
                reader=csv.DictReader(f)
                if sid not in (reader.fieldnames or []):raise ValueError("CSV header")
                for r in reader:
                    date=r.get("observation_date") or r.get("DATE")
                    try:dt.date.fromisoformat(date);v=float(r[sid])
                    except (TypeError,ValueError):continue
                    if math.isfinite(v):rows.append([date,v])
            if not rows:raise ValueError("No numeric data")
            series.append({"id":sid,"label":name,"unit":unit,"frequency":freq,"source":agency+" via FRED","sourceUrl":"https://fred.stlouisfed.org/series/"+sid,"rawSha256":sha,"retrieved":now(),"published":None,"revision":None,"quality":"latest revised; observation labels are source period labels; not historical vintages","license":"Government statistical series; consult source-specific FRED notes. Private research only.","rows":rows})
        except Exception as e:
            if p.exists():p.unlink()
            fail.append({"series":sid,"error":type(e).__name__})
    dump(root/"fred.json",{"country":"USA","series":series,"failures":fail})
    return {"source":"FRED","status":"normalized" if series else "unavailable","series":len(series),"observations":sum(len(s["rows"]) for s in series),"failures":fail}
def main():
    with tempfile.TemporaryDirectory(prefix="bubble-history-") as t:
        root=pathlib.Path(t);src=root/"data";src.mkdir();status=[]
        for fn in (shiller,boe,fred):
            try:status.append(fn(src))
            except Exception as e:
                status.append({"source":fn.__name__,"status":"unavailable","error":type(e).__name__,"detail":str(e)[:180]})
                for filename in ({"shiller":["shiller.xls","shiller.json"],"boe":["boe-millennium.xlsx","boe-register.json"]}.get(fn.__name__,[])):
                    (src/filename).unlink(missing_ok=True)
        dump(src/"coverage.json",{"schema":1,"retrieved":now(),"sources":status,"note":"Only successful files retained. Private research. No vintage claims."})
        print(json.dumps(status),flush=True)
        if not any(x["status"]!="unavailable" for x in status):raise RuntimeError("No source acquired; previous archive preserved")
        spec=importlib.util.spec_from_file_location("resource_publisher",pathlib.Path(__file__).with_name("migrate-tang-r2.py"))
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        mod.publish(src,root/"packed","bubble-lab-history")
if __name__=="__main__":main()
