"""Private, noncommercial JST R6 acquisition and shared resource publication.
No data or credentials are committed to this public repository.
"""
import argparse, datetime, hashlib, importlib.util, json, math, pathlib, tempfile, urllib.request
from openpyxl import load_workbook

URL="https://www.macrohistory.net/app/download/9834512569/JSTdatasetR6.xlsx?t=1763503850"
SOURCE="https://www.macrohistory.net/database/"
LICENSE="https://creativecommons.org/licenses/by-nc-sa/4.0/"
ATTRIBUTION=[
"Jorda, Schularick and Taylor (2017), Macrofinancial History and the New Business Cycle Facts, NBER Macroeconomics Annual 2016, vol. 31.",
"Jorda, Knoll, Kuvshinov, Schularick and Taylor (2019), The Rate of Return on Everything, 1870-2015, QJE 134(3), 1225-1298.",
"Jorda, Richter, Schularick and Taylor (2021), Bank capital redux: solvency, liquidity, and crisis, Review of Economic Studies 88(1), 260-286."
]
FIELDS={
"gdp":["Nominal GDP","local currency"],"rgdpbarro":["Real GDP per capita","index, 2005=100"],
"rconsbarro":["Real consumption per capita","index, 2006=100"],"pop":["Population","source units"],
"cpi":["Consumer prices","index, 1990=100"],"hpnom":["Nominal house prices","index, 1990=100"],
"tloans":["Private nonfinancial bank loans","local currency"],"tmort":["Mortgage loans","local currency"],
"thh":["Household loans","local currency"],"tbus":["Business loans","local currency"],
"money":["Broad money","local currency"],"narrowm":["Narrow money","local currency"],
"stir":["Short-term interest rate","% per year"],"ltrate":["Long-term interest rate","% per year"],
"unemp":["Unemployment rate","%"],"wage":["Wages","index, 1990=100"],
"crisisjst":["Systemic financial crisis indicator","0 or 1"],"peg":["Exchange-rate peg","0 or 1"],
"eq_tr":["Nominal equity total return","decimal return"],"eq_capgain":["Nominal equity capital gain","decimal return"],
"housing_tr":["Nominal housing total return","decimal return"],"eq_dp":["Dividend yield","decimal ratio"],
"eq_tr_interp":["Equity total return interpolation flag","source flag"],"eq_capgain_interp":["Equity capital gain interpolation flag","source flag"],
"eq_dp_interp":["Dividend yield interpolation flag","source flag"],"housing_capgain_ipolated":["Housing capital gain interpolation flag","source flag"],"rent_ipolated":["Rent interpolation flag","source flag"]
}
def acquire(folder):
    folder.mkdir(parents=True,exist_ok=False)
    workbook=folder/"JSTdatasetR6.xlsx"
    h=hashlib.sha256();n=0
    req=urllib.request.Request(URL,headers={"User-Agent":"BubbleLab academic research (private, noncommercial)"})
    with urllib.request.urlopen(req,timeout=90) as r, workbook.open("xb") as f:
        if not r.geturl().startswith("https://"):raise ValueError("Non-HTTPS redirect")
        while chunk:=r.read(1024*1024):
            n+=len(chunk)
            if n>50*1024*1024:raise ValueError("Unexpected workbook size")
            h.update(chunk);f.write(chunk)
    return workbook,h.hexdigest()
def normalize(workbook,folder,sha):
    book=load_workbook(workbook,read_only=True,data_only=True)
    sheets=[]
    for ws in book.worksheets:
        it=ws.values
        header=next(it,None)
        if header is None:continue
        columns={str(v).strip().lower():i for i,v in enumerate(header) if v is not None}
        if {"year","iso","gdp","rgdpbarro","tloans","crisisjst","hpnom","cpi"}.issubset(columns):
            sheets.append((ws.title,columns,it))
    if len(sheets)!=1:raise ValueError("Expected exactly one matching JST panel sheet")
    sheet,cols,it=sheets[0]
    keys=[k for k in FIELDS if k in cols]
    for k in ("eq_capgain","eq_tr","stir","unemp"):
        if k not in keys:raise ValueError("Expected column missing: "+k)
    out=[];seen=set()
    def num(v):
        if isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v):return v
        return None
    for row in it:
        y=num(row[cols["year"]]);iso=str(row[cols["iso"]]).strip().upper()
        if y is None or not iso.isalpha() or len(iso)!=3 or int(y)!=y or not 1870<=y<=2026:continue
        key=(iso,int(y))
        if key in seen:raise ValueError("Duplicate country-year")
        seen.add(key)
        vals=[num(row[cols[k]]) for k in keys]
        for k in ("crisisjst","peg"):
            if k in keys and vals[keys.index(k)] not in (None,0,1):raise ValueError("Invalid binary indicator "+k)
        out.append([iso,int(y),*vals])
    book.close()
    countries=sorted({r[0] for r in out});years=[r[1] for r in out]
    if len(countries)!=18 or not {"GBR","USA","JPN","DEU","FRA"}.issubset(countries) or min(years)!=1870 or len(out)<2500:raise ValueError("JST R6 coverage not as expected")
    stamp=datetime.datetime.now(datetime.timezone.utc).isoformat()
    meta={"schema":1,"dataset":"JST R6","source":SOURCE,"download":URL,"license":LICENSE,"attribution":ATTRIBUTION,"retrieved":stamp,"rawSha256":sha,"sheet":sheet,"publicationDate":None,"revisionDate":None,"quality":"retrospective revised panel; release availability for individual observations unknown; not eligible for strict point-in-time replay","fields":{k:{"label":FIELDS[k][0],"unit":FIELDS[k][1]} for k in keys},"columns":["country","year",*keys],"coverage":{"countries":countries,"firstYear":min(years),"lastYear":max(years),"countryYears":len(out),"numericValues":sum(v is not None for row in out for v in row[2:])}}
    (folder/"panel.json").write_text(json.dumps({**meta,"rows":sorted(out)},separators=(",",":"),allow_nan=False))
    (folder/"register.json").write_text(json.dumps(meta,indent=2,allow_nan=False))
    (folder/"LICENSE.txt").write_text("JST R6: CC BY-NC-SA 4.0. Non-commercial research only. Identical terms apply to shared adaptations. "+LICENSE+"\n"+SOURCE+"\n"+"\n".join(ATTRIBUTION)+"\n")
    print(json.dumps(meta["coverage"]),flush=True)
    return meta
def main():
    p=argparse.ArgumentParser();p.add_argument("--publish",action="store_true");a=p.parse_args()
    with tempfile.TemporaryDirectory(prefix="bubble-private-") as t:
        root=pathlib.Path(t);folder=root/"dataset"
        workbook,sha=acquire(folder);normalize(workbook,folder,sha)
        if a.publish:
            spec=importlib.util.spec_from_file_location("resource_publisher",pathlib.Path(__file__).with_name("migrate-tang-r2.py"))
            publisher=importlib.util.module_from_spec(spec);spec.loader.exec_module(publisher)
            publisher.publish(folder,root/"packed","bubble-lab")
if __name__=="__main__":main()
