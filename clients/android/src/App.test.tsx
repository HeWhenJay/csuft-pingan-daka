import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { addAccount, addHistory } from './storage/localStore'
import * as flow from './core/checkinFlow'

describe('mobile application shell', () => {
  it('offers the four text-labelled primary modules required by the new navigation', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: '平安打卡' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '首页',
      '签到',
      '批量',
      '我的',
    ])
  })

  it('switches the active module without removing the text wordmark', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('tab', { name: '签到' }))

    expect(screen.getByRole('heading', { name: '签到' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '平安打卡' })).toBeInTheDocument()
  })

  it('keeps account management and batch selection in their own modules', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('tab', { name: '我的' }))
    await user.click(screen.getByRole('button', { name: '添加账号' }))
    await user.type(screen.getByLabelText('OpenId'), '12345678901234567890')
    await user.click(screen.getByRole('button', { name: '保存账号' }))

    expect(screen.getAllByText('123456789012...').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('tab', { name: '批量' }))
    await user.click(screen.getByRole('checkbox'))

    expect(screen.getByText('1 已选')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '批量检查状态' })).toBeInTheDocument()
  })

  it('uses text branding without image elements in the application shell', () => {
    const { container } = render(<App />)

    expect(screen.getByRole('heading', { name: '平安打卡' })).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('connects tabs to the active panel and supports keyboard navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    screen.getByRole('tab', { name: '首页' }).focus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: '我的', selected: true })).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: '我的' })).toBeInTheDocument()
    await user.keyboard('{Home}{ArrowRight}')
    expect(screen.getByRole('tab', { name: '签到', selected: true })).toHaveFocus()
  })

  it('offers account setup directly from an empty batch', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('tab', { name: '批量' }))
    await user.click(screen.getByRole('button', { name: '管理账号' }))
    expect(screen.getByRole('button', { name: '添加账号' })).toBeEnabled()
  })

  it('masks stored nicknames in history as well as account selections', async () => {
    const user = userEvent.setup()
    addHistory({
      id: 'test', openId: 'synthetic-test-account', accountLabel: '示例名',
      timestamp: '2026-07-31T13:00:00Z', taskName: '测试', status: 'success', message: '',
    })
    render(<App />)
    await user.click(screen.getByRole('tab', { name: '我的' }))
    expect(screen.queryByText('示例名')).toBeNull()
    expect(screen.getByText('示*名')).toBeInTheDocument()
  })

  it('hides the next account after using the explicit reveal button', async () => {
    const user = userEvent.setup()
    addAccount('test-first-identifier', '示例甲')
    addAccount('test-second-identifier', '示例乙')
    render(<App />)
    await user.click(screen.getByRole('tab', { name: '我的' }))
    await user.click(screen.getByRole('button', { name: '显示 OpenId' }))
    expect(screen.getByText('test-first-identifier')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '选择' }))
    expect(screen.queryByText('test-second-identifier')).toBeNull()
    expect(screen.getByRole('button', { name: '显示 OpenId' })).toBeVisible()
  })

  it.each([
    { owner: '批量', other: '签到', action: '批量检查状态', cancel: '取消批量操作' },
    { owner: '签到', other: '批量', action: '检查状态', cancel: '取消当前操作' },
  ])('keeps the $owner progress link and cancellation on the running task', async ({
    owner, other, action, cancel,
  }) => {
    const check = vi.spyOn(flow, 'runStatusCheck').mockImplementation(
      (_id, _callbacks, signal) => new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve(), { once: true })
      }),
    )
    const user = userEvent.setup()
    const tab = (name: string) => user.click(screen.getByRole('tab', { name }))
    const button = (name: string) => screen.getByRole('button', { name })
    addAccount('test-account-id', '示例甲')
    render(<App />)
    await tab('批量')
    await user.click(screen.getByRole('checkbox'))
    await tab(owner)
    await user.click(button(action))
    await tab('首页')
    await user.click(button('查看进度'))
    expect(screen.getByRole('tab', { selected: true, name: owner })).toBeInTheDocument()
    expect(button(cancel)).toBeEnabled()
    expect(screen.queryByRole('complementary')).toBeNull()

    await tab(other)
    expect(screen.queryByRole('button', { name: /检查状态/ })).toBeNull()
    expect(button(cancel)).toBeEnabled()
    await user.click(button('查看进度'))
    expect(screen.getByRole('tab', { selected: true, name: owner })).toBeInTheDocument()
    await tab('我的')
    await user.click(button(cancel))
    expect(check).toHaveBeenCalledTimes(1)
    expect(check.mock.calls[0][2]?.aborted).toBe(true)
    expect(screen.queryByRole('complementary')).toBeNull()
    await tab(other)
    expect(button(other === '批量' ? '批量检查状态' : '检查状态')).toBeEnabled()
  })

  it('skips history storage and timestamp formatting on unrelated rerenders', async () => {
    const user = userEvent.setup()
    addHistory({
      id: 'local', openId: 'synthetic-id', taskName: '测试任务', status: 'success',
      timestamp: '2026-07-31T13:00:00Z', message: '',
    })
    const { rerender } = render(<App />)
    await user.click(screen.getByRole('tab', { name: '我的' }))
    const read = vi.spyOn(Storage.prototype, 'getItem')
    const format = vi.spyOn(Date.prototype, 'toLocaleString')
    rerender(<App />)
    expect(read).not.toHaveBeenCalledWith('safecheckin_history')
    expect(format).not.toHaveBeenCalled()
    expect(screen.getByText('测试任务')).toBeVisible()
  })
})
