"""Rebuild all original models with Python's standard library. No references required."""
import argparse,json
from pathlib import Path
from meshlib import Asset
from characters import BUILDERS as CHARACTERS
from weapons import BUILDERS as WEAPONS

ROOT=Path(__file__).resolve().parent

def main():
    parser=argparse.ArgumentParser();parser.add_argument('ids',nargs='*');args=parser.parse_args()
    contract=json.loads((ROOT.parent/'contract.json').read_text(encoding='utf-8'))
    builders={**CHARACTERS,**WEAPONS};stats=[]
    for spec in contract['models']:
        if args.ids and spec['id'] not in args.ids:continue
        asset=Asset(spec,contract['finishes']);builders[spec['id']](asset)
        row=asset.save(ROOT/'glb'/spec['file']);row['budget']=spec['maxTriangles'];stats.append(row)
        print(f"{row['id']:10} {row['triangles']:6}/{row['budget']:6} triangles   {row['bytes']/1024:7.1f} KiB")
    (ROOT/'build-stats.json').write_text(json.dumps(stats,indent=2)+'\n')

if __name__=='__main__':main()
