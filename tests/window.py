from pathlib import Path
from playwright.sync_api import sync_playwright
from contextlib import contextmanager
import os, sys, time, tempfile, subprocess, socket, urllib.request, json, ctypes
from ctypes import wintypes
root=Path(__file__).resolve().parents[1]
exe=root/'bin/Debug/net10.0-windows/win-x64/Songjian.exe'
screen=root/'tests/proofs'
screen.mkdir(exist_ok=True)
usr=ctypes.windll.user32
def windows(pid):
    handles=[]
    def collect(hwnd,param):
        owner=wintypes.DWORD()
        usr.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
        if owner.value==pid and usr.IsWindowVisible(hwnd):
            handles.append(hwnd)
        return True
    cb=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)(collect)
    usr.EnumWindows(cb,0)
    return handles
def close_window(proc):
    for hwnd in windows(proc.pid):
        usr.PostMessageW(hwnd,0x0010,0,0)
    proc.wait(6)
    assert proc.returncode==0
@contextmanager
def start(p,base):
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    env={**os.environ,'SONGJIAN_TEST_DIR':str(base),'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS':f'--remote-debugging-port={port} --remote-debugging-address=127.0.0.1'}
    proc=subprocess.Popen([str(exe)],cwd=exe.parent,env=env)
    try:
        url=f'http://127.0.0.1:{port}'
        end=time.time()+12
        while time.time()<end:
            if proc.poll() is not None: raise RuntimeError('startup failed: '+str(proc.returncode))
            try:
                tabs=json.load(urllib.request.urlopen(url+'/json/list', timeout=.3))
                if any('songjian.invalid/index.html' in t['url'] for t in tabs):break
            except OSError: pass
            time.sleep(.15)
        else:
            print('windows',windows(proc.pid),list(base.iterdir()))
            raise RuntimeError('WebView2 test endpoint unavailable')
        browser=p.chromium.connect_over_cdp(url)
        page=next(x for ctx in browser.contexts for x in ctx.pages if 'songjian.invalid' in x.url)
        page.set_default_timeout(3200)
        page.on('pageerror',lambda error: print('PAGEERROR',error))
        page.on('console',lambda log:print('console',log.text) if log.type=='error' else None)
        page.wait_for_load_state()
        page.wait_for_timeout(350)
        assert (base/'desktop').is_dir(), 'test isolation'
        yield page,proc
    finally:
        if proc.poll() is None:
            try:close_window(proc)
            except Exception:
                proc.terminate()
                proc.wait(3)
def snapshot(page,name):
    page.wait_for_timeout(180)
    page.screenshot(path=screen/(name+'.png'),scale="css")
def preview(p,base):
    with start(p,base) as (page,proc):
        print(page.locator('body').inner_text())
        print('viewport',page.evaluate('[innerWidth,innerHeight,devicePixelRatio,document.activeElement.id]'))
        snapshot(page,'blank')
        page.locator('#title').fill('湖畔随笔')
        page.locator('#body').fill('越过山坡，能看见一小片湖。风吹过来，水面像翻动的书页。\n\n关于这次散步，想记住三件小事。\n• 松针的香气，和石阶上刚晒干的雨痕\n• 岸边有人支起画架，用青色描出山的轮廓\n• 归途经过旧书店，买了一本诗集 📖\n\n☐ 把照片整理好，寄给同行的朋友\n☑ 在地图上标记那条小路')
        page.wait_for_timeout(900)
        print('text files',list((base/'desktop').glob('*.txt')))
        snapshot(page,'filled')
        page.click('#appearance')
        snapshot(page,'settings')
        page.click('[data-theme=dark]')
        page.keyboard.press('Escape')
        snapshot(page,'dark')
        page.click('[data-do=new]')
        page.set_viewport_size({'width':850,'height':565})
        snapshot(page,'small')
if __name__=='__main__':
    with sync_playwright() as p, tempfile.TemporaryDirectory(prefix='songjian-ui-',ignore_cleanup_errors=True) as t:
        preview(p,Path(t))
