import { expect } from '@playwright/test'
import { API, test } from './fixtures'

test('계정 점검표와 직접 추가한 앱은 새로고침해도 남고, 로그인 확인 말고는 /api를 부르지 않고, 화면을 넘치지 않는다', async ({ page }) => {
  const calls: string[] = []
  await page.route(API, (route) => (calls.push(route.request().url()), route.abort()))
  await page.goto('/#/security')
  const github = page.getByRole('article', { name: 'GitHub 계정' })
  await github.getByLabel(/2단계 인증/).check()
  await github.getByLabel(/키 만료일/).fill('2027-01-10')
  const form = page.getByRole('form', { name: '앱 직접 추가' })
  await form.getByLabel('앱 이름').fill(`이름이 아주 긴 비공개 앱 ${'long-name-'.repeat(4)}`)
  await form.getByLabel('주소(선택)', { exact: true }).fill('http://not-https.example')
  await form.getByRole('button', { name: '추가' }).click()
  const rows = page.getByRole('list', { name: '관리자 앱' }).getByRole('listitem')
  await expect(rows).toHaveCount(6) // 브라우저가 https가 아닌 주소를 막는다.
  await form.getByLabel('주소(선택)', { exact: true }).fill('https://private.example')
  await form.getByLabel('관리자 주소(선택)').fill('https://private.example/admin')
  await form.getByRole('button', { name: '추가' }).click()
  await expect(rows).toHaveCount(7)
  await expect(rows.first()).toContainText('claude-approver')
  await expect(form.getByLabel('앱 이름')).toHaveValue('')
  await rows.last().getByRole('checkbox', { name: /로그인 잠금 확인$/ }).check()
  await page.getByText('여러 개 한꺼번에 넣기').click()
  await page.getByLabel('한 줄에 하나씩').fill('첫째 | https://one.example | https://one.example/admin\n둘째')
  await page.getByRole('button', { name: '모두 추가' }).click()
  await expect(rows).toHaveCount(9)

  await page.reload()
  await expect(github.getByLabel(/2단계 인증/)).toBeChecked()
  await expect(github.getByLabel(/키 만료일/)).toHaveValue('2027-01-10')
  await expect(rows).toHaveCount(9)
  await expect(rows.nth(6)).toContainText('로그인 잠금 확인')
  await page.getByText('여러 개 한꺼번에 넣기').click()
  const found = await page.evaluate(() => {
    const targets = [...document.querySelectorAll('.account .check, .account input[type=date], .more-apps a, .more-apps button, .more-apps .check, .own-app input, .own-app button, .own-app textarea')]
    return { over: document.documentElement.scrollWidth - innerWidth, small: targets.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.outerHTML) }
  })
  expect(found).toEqual({ over: 0, small: [] })
  expect(calls).toEqual([])
})
