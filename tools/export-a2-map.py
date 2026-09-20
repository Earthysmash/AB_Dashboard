#!/usr/bin/env python3
"""Read-only AimDK A2 v2.1 map export, using Python standard library only."""
import argparse
import json
from pathlib import Path
import urllib.request


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',default='http://192.168.100.110:50807')
    parser.add_argument('--map-id',help='Omit to export the current working map')
    parser.add_argument('--output',default='a2-map.json')
    args=parser.parse_args()
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def rpc(method,payload):
        req=urllib.request.Request(args.url.rstrip('/')+'/rpc/aimdk.protocol.MappingService/'+method,
            json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
        with opener.open(req,timeout=30) as response:
            raw=response.read(32*1024*1024+1)
        if len(raw)>32*1024*1024: raise ValueError('Map response exceeds browser import limit of 32 MB')
        return json.loads(raw)
    map_id=args.map_id
    if not map_id:
        map_id=rpc('GetCurrentWorkingMap',{'command':'MappingCommand_GET_CURRENT_WORKING_MAP'})['data']['map_id']
    result=rpc('Get2DWholeMap',{'command':'MappingCommand_GET_2D_WHOLE_MAP','map_id':str(map_id)})
    if not isinstance(result.get('data',{}).get('map_data'),str):
        raise ValueError('Response has no map_data; inspect robot map service')
    with Path(args.output).open('x',encoding='utf-8') as stream: json.dump(result,stream,ensure_ascii=False)
    print('Exported map',map_id,'to',args.output,'(read-only; robot map unchanged)')


if __name__=='__main__': main()
