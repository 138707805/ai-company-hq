import { expect, type Page } from '@playwright/test'
import { expectLayer, expectTab, go, test } from './fixtures'

const panel = (page: Page) => page.getByRole('dialog', { name: 'CEO 명령창' })
const input = (page: Page) => page.getByLabel('화면 명령 또는 업무 지시')
const openPanel = (page: Page) => page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
async function say(page: Page, text: string) {
  await input(page).fill(text)
  await input(page).press('Enter')
}

test('화면 명령은 바로 실행하고 명령창을 닫는다', async ({ page }) => {
  await page.goto('/')
  await openPanel(page)
  await expect(input(page)).toBeFocused()
  await say(page, '프로젝트 열어')
  await expect(panel(page)).toBeHidden()
  await expectTab(page, 'projects')
  await expect(page.getByRole('status')).toContainText('‘프로젝트’ 화면을 열었습니다.')

  // 같은 탭의 필터만 바꾸는 명령은 히스토리를 늘리지 않고, 앞으로가기로도 필터가 풀리지 않는다.
  await openPanel(page)
  await expectLayer(page, 1)
  await say(page, '승인 대기 보여줘')
  await expectLayer(page, 0)
  await expectTab(page, 'projects', '?status=review')
  await page.evaluate(() => history.forward())
  await page.waitForTimeout(200)
  await expectTab(page, 'projects', '?status=review')
  await page.goBack()
  await expectTab(page, 'overview')
})

test('다크모드와 라이트모드 명령으로 테마를 바꾼다', async ({ page }) => {
  await page.goto('/')
  for (const [text, theme] of [['다크모드', 'dark'], ['라이트 모드로 바꿔 주세요.', 'light']]) {
    await openPanel(page)
    await say(page, text)
    await expect(panel(page)).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  }
  await expectTab(page, 'overview')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('업무 지시를 저장하고, 완료하고, 복사하고, 지운다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await openPanel(page)
  await say(page, '공모전 마감 좀 봐줘')
  await say(page, '점심 메뉴 골라줘')
  const items = panel(page).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('미분류')
  await expect(items.nth(1)).toContainText('공모전·전략본부')
  await expect(items.nth(1).locator('time')).toHaveText(/^\d{4}-\d\d-\d\d \d\d:\d\d KST$/)
  await expect(items.nth(1).locator('time')).toHaveAttribute('datetime', /^\d{4}-.+Z$/)

  await items.nth(0).getByRole('checkbox').check()
  await page.reload()
  await openPanel(page)
  await expect(items.nth(0).getByRole('checkbox')).toBeChecked()
  await expect(items.nth(1).getByRole('checkbox')).not.toBeChecked()

  const copied = async () => {
    await page.getByRole('button', { name: '비서 채팅용 복사' }).click()
    await expect(panel(page).getByRole('status')).toContainText('복사됨')
    return page.evaluate(() => navigator.clipboard.readText())
  }
  expect(await copied()).toMatch(/^\[범용 비서실 업무 지시 1건\]\n1\. \[공모전·전략본부 · Claude Code Opus 5\.6 엑스트라\] 공모전 마감 좀 봐줘 \(.+ KST\)$/)
  await page.getByRole('group', { name: '복사 범위' }).getByRole('button', { name: '전체' }).click()
  expect(await copied()).toContain('2. [완료] [미분류] 점심 메뉴 골라줘')

  // 삭제 확인창의 Escape와 뒤로가기는 확인창만 닫는다.
  const confirm = page.getByRole('dialog').filter({ hasText: '삭제할까요?' })
  const remove = page.getByRole('button', { name: '‘점심 메뉴 골라줘’ 삭제' })
  for (const close of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
    await remove.click()
    await expect(confirm).toBeVisible()
    await expectLayer(page, 2)
    await close()
    await expect(confirm).toBeHidden()
    await expectLayer(page, 1)
    await expect(panel(page)).toBeVisible()
    await expect(remove).toBeFocused()
  }
  await remove.click()
  await confirm.getByRole('button', { name: '확인' }).click()
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('공모전 마감 좀 봐줘')
})

test('명령창을 연 채 뒤로가거나 Escape를 누르면 명령창만 닫히고 탭은 그대로다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'contests')
  const opener = page.getByRole('banner').getByRole('button', { name: '명령창 열기' })
  const ways = [() => page.goBack(), () => page.keyboard.press('Escape'), () => page.getByRole('button', { name: '명령창 닫기' }).click()]
  for (const close of ways) {
    await opener.click()
    await expectLayer(page, 1)
    await close()
    await expect(panel(page)).toBeHidden()
    await expect(opener).toBeFocused()
    await expectLayer(page, 0)
    await expectTab(page, 'contests')
  }
  await page.keyboard.press('Control+k')
  await expect(input(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await page.goBack()
  await expectTab(page, 'overview')
})

test('음성인식이 없는 브라우저에서는 안내하고 입력은 받는다', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, name, { value: undefined })
  })
  await page.goto('/')
  await openPanel(page)
  await expect(panel(page)).toContainText('이 브라우저는 음성인식을 지원하지 않아요. 아래에 입력해 주세요')
  await expect(page.getByRole('button', { name: '말하기' })).toHaveCount(0)
  await say(page, '헌법')
  await expectTab(page, 'charter')
})

test('듣는 동안 주홍 점과 안내를 보이고, 들은 말을 입력칸에 옮겨 실행한다', async ({ page }) => {
  await page.addInitScript(() => {
    class Fake {
      onresult?: (e: object) => void
      start() {
        Object.assign(window, { hear: (transcript: string, isFinal: boolean) => this.onresult?.({ results: [{ isFinal, 0: { transcript, confidence: 0.9 } }] }) })
      }
      abort() {}
    }
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, name, { value: Fake })
  })
  const hear = (text: string, final: boolean) => page.evaluate(([t, f]) => (window as unknown as { hear: (t: unknown, f: unknown) => void }).hear(t, f), [text, final] as const)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await openPanel(page)
  await page.getByRole('button', { name: '말하기' }).click()
  await expect(panel(page).getByRole('status')).toHaveText('듣고 있어요')
  await expect(page.getByRole('button', { name: '중지' })).toBeVisible()
  const dot = page.locator('.dot')
  await expect(dot).toHaveCSS('background-color', 'rgb(176, 52, 26)')
  await expect(dot).toHaveCSS('animation-name', 'blink')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(dot).toHaveCSS('animation-name', 'none')
  await hear('영상', false)
  await expect(input(page)).toHaveValue('영상')
  await hear('영상 탭 열어 줘', true)
  await expect(panel(page)).toBeHidden()
  await expectTab(page, 'media')
})

test('마이크 오류의 까닭과 코드는 스크롤하지 않아도 다 보인다', async ({ page }) => {
  await page.addInitScript(() => {
    class Fake {
      onerror?: (e: object) => void
      onend?: () => void
      start() {
        setTimeout(() => {
          this.onerror?.({ error: 'service-not-allowed' })
          this.onend?.()
        })
      }
      abort() {}
    }
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, name, { value: Fake })
    navigator.mediaDevices.getUserMedia = async () => new MediaStream()
  })
  await page.goto('/')
  await openPanel(page)
  await page.getByRole('button', { name: '말하기' }).click()
  const problem = panel(page).getByRole('alert')
  await expect(problem).toContainText('오류 코드: service-not-allowed / ok')
  await expect(problem).toBeInViewport({ ratio: 1 })
})
