import { expect, type Page } from '@playwright/test'
import { TITLES, expectLayer, expectTab, go, openSettings, test, type Tab } from './fixtures'

const length = 'history.length'

/** 상황판 안쪽 조직도(좁은 폰에서는 상세 현황을 펴야 보인다)의 칸으로 개발부를 연다. */
const openDev = async (page: Page) => {
  const details = page.locator('details.board-more')
  if ((await details.count()) && !(await details.evaluate((el: HTMLDetailsElement) => el.open))) await details.locator('summary').click()
  await page.getByRole('main').getByRole('link', { name: /^개발부(,|$)/ }).click()
}
const historyLength = (page: Page) => page.evaluate<number>(length)

test('채팅 첫 화면 → 상황판 → 개발부 → 공모전 → 보안실 → 비용부에서 뒤로가기 한 번이면 상황판, 한 번 더면 채팅, 또 한 번이면 사이트를 벗어난다', async ({ page }, info) => {
  await page.goto('about:blank')
  await page.goto('/')
  await expectTab(page, 'chat')
  const before = await historyLength(page)
  await go(page, 'overview')
  await expectTab(page, 'overview')
  await openDev(page)
  await expectTab(page, 'projects', '?division=dev')
  for (const tab of ['contests', 'security', 'costs'] as const) {
    await go(page, tab)
    await expectTab(page, tab)
  }
  await expectLayer(page, 0)
  // 채팅→상황판, 상황판→부 두 번만 엔트리가 늘고, 부끼리는 바꿔 쓴다. 모바일은 더보기 시트를 거친다.
  expect(await historyLength(page)).toBe(before + 2 + (info.project.name === 'desktop' ? 0 : 1))
  await page.evaluate(() => scrollTo(0, 300))
  await page.goBack()
  await expectTab(page, 'overview')
  await expect.poll(() => page.evaluate('scrollY')).toBe(0)
  await page.goForward()
  await expectTab(page, 'costs')
  await page.goBack()
  await expectTab(page, 'overview')
  await page.goBack()
  await expectTab(page, 'chat')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('조직도에서 들어간 부는 어디를 거쳐도 조직도로, 그다음 채팅 첫 화면으로 돌아오고 벗어난다', async ({ page }) => {
  await page.goto('about:blank')
  await page.goto('/')
  await go(page, 'org')
  await expectTab(page, 'org')
  await openDev(page)
  for (const tab of ['media', 'schedule', 'intel'] as const) {
    await go(page, tab)
    await expectTab(page, tab)
  }
  await page.goBack()
  await expectTab(page, 'org')
  await page.goBack()
  await expectTab(page, 'chat')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('상황판 탭은 깔려 있던 상황판으로 돌아가고, 거기서 뒤로가면 채팅 첫 화면, 또 뒤로가면 사이트를 벗어난다', async ({ page }) => {
  await page.goto('about:blank')
  await page.goto('/')
  await go(page, 'overview')
  await expectTab(page, 'overview')
  for (const root of ['overview', 'org'] as const) {
    if (root === 'org') await go(page, 'org')
    await openDev(page)
    await go(page, 'contests')
    await expectTab(page, 'contests')
    await go(page, 'overview')
    await expectTab(page, 'overview')
  }
  await page.goBack()
  await expectTab(page, 'chat')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('바로 접속한 부에서 개요나 조직도로 가도 지나온 부가 남지 않는다', async ({ page }) => {
  for (const first of ['costs', 'org'] as const) {
    await page.goto('about:blank')
    await page.goto(`/#/${first}`)
    if (first === 'org') await openDev(page)
    await go(page, 'schedule')
    await expectTab(page, 'schedule')
    await go(page, 'overview')
    await expectTab(page, 'overview')
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  }
})

test('명령창으로 부를 옮겨 다녀도 엔트리는 하나다', async ({ page }) => {
  await page.goto('about:blank')
  await page.goto('/')
  for (const [text, tab] of [['공모전', 'contests'], ['비용', 'costs'], ['보안실', 'security']] as const) {
    await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
    await expectLayer(page, 1)
    await page.getByLabel('화면 명령 또는 업무 지시').fill(text)
    await page.getByLabel('화면 명령 또는 업무 지시').press('Enter')
    await expectTab(page, tab)
    await expectLayer(page, 0)
  }
  await page.goBack()
  await expectTab(page, 'chat')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('같은 탭을 다시 눌러도 히스토리가 늘지 않는다', async ({ page }) => {
  await page.goto('/')
  const before = await page.evaluate(length)
  await go(page, 'chat')
  await go(page, 'chat')
  await expectTab(page, 'chat')
  expect(await page.evaluate(length)).toBe(before)
})

for (const tab of Object.keys(TITLES) as Tab[])
  test(`#/${tab} 직접 접속과 새로고침은 그 탭을 유지한다`, async ({ page }) => {
    await page.goto(`/#/${tab}`)
    await expectTab(page, tab)
    await page.reload()
    await expectTab(page, tab)
  })

test('해시가 없거나 모르는 해시면 #/chat(첫 화면)으로 바꾼다', async ({ page }) => {
  await page.goto('/')
  await expectTab(page, 'chat')
  expect(await page.evaluate('location.hash')).toBe('#/chat')
  await page.goto('/?x=1#/foo')
  await expectTab(page, 'chat')
  await expect(page).toHaveURL(/#\/chat$/)
  await go(page, 'media')
  await expectTab(page, 'media')
  await page.evaluate(() => (location.hash = '#/nope'))
  await expectTab(page, 'chat')
  await page.goBack()
  await expectTab(page, 'media')
})

test('2.0의 주소는 새 화면으로 바꿔 열고 엔트리를 더하지 않는다', async ({ page }) => {
  for (const [old, tab] of [['video', 'media'], ['projects?division=intel', 'intel'], ['projects?division=schedule', 'schedule'], ['projects?division=cost', 'costs']] as const) {
    await page.goto('about:blank')
    await page.goto(`/#/${old}`)
    await expectTab(page, tab)
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  }
})

test('루트에서 뒤로가면 가짜 엔트리 없이 사이트를 벗어난다', async ({ page }) => {
  await page.goto('about:blank')
  const before = Number(await page.evaluate(length))
  await page.goto('/')
  await expectTab(page, 'chat')
  // page.goto가 만든 엔트리는 하나뿐이고, 정규화가 더하지 않아야 한다.
  expect(await page.evaluate(length)).toBe(before + 1)
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('공모전 폼을 연 채 뒤로가면 폼만 닫고, 한 번 더 누르면 이전 탭으로 간다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'contests')
  const add = page.getByRole('button', { name: '새 항목 추가' })
  await add.click()
  await expect(page.getByRole('form')).toBeVisible()
  await expectLayer(page, 1)
  await page.goBack()
  await expect(page.getByRole('form')).toBeHidden()
  await expect(add).toBeFocused()
  await expectTab(page, 'contests')

  // 앞으로가기로 닫힌 폼의 엔트리에 가도 제자리로 돌아온다.
  await page.evaluate(() => history.forward())
  await page.waitForTimeout(200)
  await expectLayer(page, 0)
  await expectTab(page, 'contests')
  await page.goBack()
  await expectTab(page, 'chat')
})

test('프로젝트 편집기를 연 채 뒤로가면 편집기만 닫는다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  const editors = page.locator('.card-actions details')
  await editors.nth(0).locator('summary').click()
  await expectLayer(page, 1)
  await editors.nth(1).locator('summary').click()
  await expectLayer(page, 2)
  await page.goBack()
  await expect(editors.nth(1)).not.toHaveAttribute('open')
  await expect(editors.nth(0)).toHaveAttribute('open')
  await page.goBack()
  await expect(editors.nth(0)).not.toHaveAttribute('open')
  await expect(editors.nth(0).locator('summary')).toBeFocused()
  await expectTab(page, 'projects')
  await page.goBack()
  await expectTab(page, 'chat')
})

test('편집기를 직접 접으면 스크롤 위치를 지키고 엔트리를 정리한다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  const summary = page.locator('.card-actions summary').first()
  await summary.click()
  await expectLayer(page, 1)
  await page.evaluate(() => scrollTo(0, 150))
  const y = await page.evaluate('scrollY')
  await summary.evaluate((el: HTMLElement) => el.click())
  await expectLayer(page, 0)
  await page.waitForTimeout(100)
  expect(await page.evaluate('scrollY')).toBe(y)
  await page.goBack()
  await expectTab(page, 'chat')
})

test('전체 초기화 확인창에서 뒤로가면 확인창만 닫고 데이터를 지킨다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  await page.getByRole('button', { name: '리스트' }).click()
  const reset = page.getByRole('button', { name: '전체 데이터 초기화' })
  await openSettings(page)
  await reset.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('모든 변경 내용을 지울까요?')
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused()
  await expectLayer(page, 1)
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(reset).toBeFocused()
  await expectTab(page, 'projects')
  expect(await page.evaluate("localStorage.getItem('ai-company-hq:v1:view')")).toBe('"list"')
  await page.goBack()
  await expectTab(page, 'chat')
})

test('확인창은 Escape, 취소, 확인, 브라우저의 닫기 요청 모두 엔트리를 남기지 않는다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  await page.getByRole('button', { name: '리스트' }).click()
  const reset = page.getByRole('button', { name: '전체 데이터 초기화' })
  await openSettings(page)
  const dialog = page.getByRole('dialog')
  const ways = [
    () => page.keyboard.press('Escape'),
    () => dialog.getByRole('button', { name: '취소' }).click(),
    () => dialog.evaluate((el: HTMLDialogElement) => el.close()), // 안드로이드 Chrome의 뒤로가기와 같은 경로
    () => dialog.getByRole('button', { name: '확인' }).click(),
  ]
  for (const close of ways) {
    expect(await page.evaluate("localStorage.getItem('ai-company-hq:v1:view')")).toBe('"list"')
    await reset.click()
    await expectLayer(page, 1)
    await close()
    await expect(dialog).toBeHidden()
    await expect(reset).toBeFocused()
    await expectLayer(page, 0)
  }
  await expect(page.getByRole('status')).toContainText('모든 데이터를 초기화했습니다.')
  expect(await page.evaluate('localStorage.length')).toBe(0)
  await page.goBack()
  await expectTab(page, 'chat')
})

test('프로젝트 초기화, 공모전 삭제, JSON 가져오기도 뒤로가기로 취소하고 확인으로 실행한다', async ({ page }) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const backThenConfirm = async (open: () => Promise<void>, untouched: () => Promise<void>) => {
    await open()
    await expect(dialog).toBeVisible()
    await expectLayer(page, 1)
    await page.goBack()
    await expect(dialog).toBeHidden()
    await untouched()
    await open()
    await dialog.getByRole('button', { name: '확인' }).click()
    await expect(dialog).toBeHidden()
    await expectLayer(page, 0)
  }

  await page.evaluate(() => localStorage.setItem('ai-company-hq:v1:projects', '{"ironfront":{"progress":12}}'))
  await page.reload()
  await openSettings(page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'JSON 내보내기' }).click()
  const exported = await (await download).path()
  await go(page, 'projects')
  const progress = page.getByRole('progressbar', { name: 'IRONFRONT 진행률' })
  await backThenConfirm(
    () => page.getByRole('button', { name: '초기화', exact: true }).click(),
    () => expect(progress).toHaveAttribute('aria-valuenow', '12'),
  )
  await expect(progress).toHaveAttribute('aria-valuenow', '45')

  await go(page, 'contests')
  const contest = page.getByRole('heading', { name: '상주시 대표축제' })
  await backThenConfirm(
    () => page.getByRole('button', { name: '상주시 대표축제 삭제' }).click(),
    () => expect(contest).toBeVisible(),
  )
  await expect(contest).toBeHidden()

  await backThenConfirm(
    () => page.getByTestId('import').setInputFiles(exported),
    () => expect(contest).toBeHidden(),
  )
  await expect(contest).toBeVisible()

  await page.goBack()
  await expectTab(page, 'chat')
})

test('폼을 저장하거나, 연 채로 새로고침하거나 탭을 옮겨도 스택이 꼬이지 않는다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'contests')
  await page.getByRole('button', { name: '새 항목 추가' }).click()
  await page.getByLabel('이름').fill('테스트 공모전')
  await page.getByLabel(/마감일과 시간/).fill('2099-01-05T10:00')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('heading', { name: '테스트 공모전' })).toBeVisible()
  await expectLayer(page, 0)

  // 수정 폼에서 다른 항목의 수정 폼으로 바로 옮겨도 엔트리는 하나다.
  await page.getByRole('button', { name: '테스트 공모전 수정' }).click()
  await expectLayer(page, 1)
  await page.getByRole('button', { name: '상주시 대표축제 수정' }).click()
  await expect(page.getByRole('form', { name: '상주시 대표축제 수정' })).toBeVisible()
  await expectLayer(page, 1)

  await page.reload()
  await expectTab(page, 'contests')
  await expectLayer(page, 0)

  await page.getByRole('button', { name: '새 항목 추가' }).click()
  await expectLayer(page, 1)
  await go(page, 'charter')
  await expect(page.getByRole('form')).toBeHidden()
  await expect.poll(() => page.evaluate('location.hash')).toBe('#/charter')
  await expectTab(page, 'charter')
  await expectLayer(page, 0)
  await page.goBack()
  await expectTab(page, 'chat')
})
