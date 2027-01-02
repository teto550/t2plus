# Builds the trial copy demo/index.html from index.html.
# Run it after every change to index.html:  python build-demo.py
import os
here=os.path.dirname(os.path.abspath(__file__))
s=open(os.path.join(here,'index.html'),encoding='utf-8').read()
def rep(a,b):
    global s
    if a not in s: raise SystemExit('not found: '+a)
    s=s.replace(a,b)
rep('const DEMO=false;','const DEMO=true;')
s=s.replace('url(fonts/','url(../fonts/')
s=s.replace('href="fonts/','href="../fonts/')
rep('href="icon.png"','href="../icon.png"')
os.makedirs(os.path.join(here,'demo'),exist_ok=True)
open(os.path.join(here,'demo','index.html'),'w',encoding='utf-8').write(s)
print('demo/index.html built')
