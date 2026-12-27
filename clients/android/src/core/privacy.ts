export function maskOpenId(openId: string): string {
  if (!openId) return ''
  if (openId.length <= 16) return openId.slice(0, 8) + '...'
  return openId.slice(0, 12) + '...'
}

export function maskAccountNo(accountNo: string): string {
  if (!accountNo) return ''
  if (accountNo.length <= 4) return accountNo
  return accountNo.slice(0, 4) + '****'
}

export function maskUserName(userName: string): string {
  if (!userName) return ''
  if (userName.length === 1) return userName
  if (userName.length === 2) return userName[0] + '*'
  return userName[0] + '*'.repeat(userName.length - 2) + userName[userName.length - 1]
}
