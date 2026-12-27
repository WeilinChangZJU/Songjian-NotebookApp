from window import start,snapshot,close_window,sync_playwright,Path,tempfile
from playwright.sync_api import expect
import sys

def edit_file(p,base):
    file=base/'desktop/随手记.txt'
    same=base/'desktop/随手记 (2).txt'
    original='一段中文，English，αβγ，🌲，𠮷。\n空白行\n\n第二行。'
    data=original.replace('\n','\r\n').encode('utf-16')
    with start(p,base) as (page,proc):
        title=page.locator('#title');body=page.locator('#body')
        click=page.click;press=page.keyboard.press;wait=page.wait_for_timeout
        done=lambda: expect(page.locator('#save span')).to_have_text('已保存至桌面',timeout=3000)
        assert not list(file.parent.glob('*.txt'))
        title.fill('随手记');press('Enter')
        expect(body).to_be_focused()
        page.keyboard.insert_text(original)
        done()
        assert file.read_bytes()==data
        print('1. UTF-16 LE BOM, CRLF, emoji and non-BMP characters')
        press('Control+n');wait(70)
        expect(title).to_have_value('')
        title.fill('随手记');body.fill('北京\n杭州\n北京')
        done()
        assert same.exists() and file.read_bytes()==data
        click('#star')
        wait(100)
        click('[data-tab=star]')
        expect(page.locator('.card')).to_have_count(1)
        expect(page.locator('#star')).to_have_class('icon starred')
        print('2. New, duplicate names, star and filter')
        press('Control+h');page.fill('#query','北京')
        expect(page.locator('#matches')).to_have_text('1 / 2')
        snapshot(page,'find')
        page.fill('#replacement','南京')
        click('[data-do=replaceAll]')
        expect(body).to_have_value('南京\n杭州\n南京')
        press('Escape')
        click('[data-do=undo]');expect(body).to_have_value('北京\n杭州\n北京')
        click('[data-do=redo]');expect(body).to_have_value('南京\n杭州\n南京')
        press('Control+a')
        click('[data-do=number]')
        expect(body).to_have_value('1. 南京\n2. 杭州\n3. 南京')
        press('Control+End');press('Enter')
        expect(body).to_have_value('1. 南京\n2. 杭州\n3. 南京\n4. ')
        press('Enter')
        expect(body).to_have_value('1. 南京\n2. 杭州\n3. 南京\n')
        press('Control+z')
        expect(body).to_have_value('1. 南京\n2. 杭州\n3. 南京\n4. ')
        print('3. Find, replace, undo, redo, list continuation')
        title.fill('城市');press('Control+s');done()
        assert not same.exists() and file.read_bytes()==data
        city=file.with_name('城市.txt')
        utf8=body.input_value().replace('\n','\r\n').encode()
        click('#encoding');page.get_by_text('UTF-8',exact=True).last.click()
        wait(300)
        assert city.read_bytes()==utf8, city.read_bytes()
        click('#encoding');page.get_by_text('UTF-8 with BOM',exact=True).last.click()
        wait(300)
        assert city.read_bytes()==b'\xef\xbb\xbf'+utf8
        print('4. Rename, explicit save, both UTF-8 variants')
        click('[data-menu=moreMenu]');click('[data-do=trash]')
        click('#ok')
        expect(page.locator('#empty h2')).to_have_text('还没有星标笔记')
        assert not city.exists()
        click('[data-tab=trash]')
        expect(body).not_to_be_editable()
        click('[data-do=restore]')
        expect(body).to_be_editable()
        assert city.read_bytes()==b'\xef\xbb\xbf'+utf8
        press('Control+k');page.keyboard.insert_text('空白行')
        expect(page.locator('.card')).to_have_count(1);press('Enter')
        expect(body).to_have_value(original)
        print('5. Trash, restore and full-text search')
        file.write_text('外部新版本',encoding='utf-16')
        body.fill('需要保护的内部版本');press('Control+s')
        expect(page.locator('#warning')).to_be_visible()
        assert file.read_text(encoding='utf-16')=='外部新版本'
        click('#warning [data-do=copy]')
        expect(title).to_have_value('随手记 · 副本')
        assert file.with_name('随手记 · 副本.txt').read_text(encoding='utf-16')=='需要保护的内部版本'
        print('6. External edit conflict and Save As')
        page.get_by_text('随手记',exact=True).first.click()
        expect(body).to_have_value('外部新版本')
        click('#appearance');click('[data-theme=green]');click('[data-do=rules]');press('Escape')
        press('F11');expect(page.locator('aside')).not_to_be_visible()
        press('Escape');expect(page.locator('aside')).to_be_visible()
        body.fill('关窗前的最后一次输入 🖋')
        close_window(proc)
    assert file.read_text(encoding='utf-16')=='关窗前的最后一次输入 🖋'
    with start(p,base) as (page,proc):
        expect(page.locator('#body')).to_have_value('关窗前的最后一次输入 🖋')
        expect(page.locator('html')).to_have_attribute('data-tone','green')
        expect(page.locator('body')).not_to_have_class('ruled')
        print('7. Focus mode, closing without delay, reopening, retained appearance')
        file.unlink()
    with start(p,base) as (page,proc):
        expect(page.locator('#warning')).to_be_visible()
        page.click('[data-do=recreate]')
        expect(page.locator('#body')).to_be_editable()
        assert file.read_text(encoding='utf-16')=='关窗前的最后一次输入 🖋'
        print('8. Recover missing file from local snapshot')
        page.keyboard.press('F1')
        expect(page.locator('#modal')).to_be_visible()
        page.click('#ok')
        snapshot(page,'restored')
        page.locator('#body').fill('要找回的临时草稿')
        proc.kill()
        proc.wait()
    with start(p,base) as (page,proc):
        page.wait_for_timeout(1100)
        expect(page.locator('#body')).to_have_value('要找回的临时草稿')
        assert file.read_text(encoding='utf-16')=='要找回的临时草稿'
        print('9. Recovered a pending draft after forced termination')
if __name__=='__main__':
    with sync_playwright() as p, tempfile.TemporaryDirectory(prefix='songjian-ui-',ignore_cleanup_errors=True) as t:
        edit_file(p,Path(t))
