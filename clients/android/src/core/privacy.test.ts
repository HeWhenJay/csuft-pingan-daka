import { describe, expect, it } from 'vitest'
import { maskAccountNo, maskOpenId, maskUserName } from './privacy'

describe('privacy masks', () => {
  it('does not expose the full OpenId in short or long forms', () => {
    expect(maskOpenId('')).toBe('')
    expect(maskOpenId('12345678')).toBe('12345678...')
    expect(maskOpenId('1234567890123456')).toBe('12345678...')
    expect(maskOpenId('12345678901234567890')).toBe('123456789012...')
  })

  it('keeps account-number and name masking behavior stable', () => {
    expect(maskAccountNo('')).toBe('')
    expect(maskAccountNo('1234')).toBe('1234')
    expect(maskAccountNo('12345')).toBe('1234****')
    expect(maskUserName('')).toBe('')
    expect(maskUserName('王')).toBe('王')
    expect(maskUserName('张三')).toBe('张*')
    expect(maskUserName('王小明')).toBe('王*明')
  })
})
