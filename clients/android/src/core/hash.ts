import blueMd5 from 'blueimp-md5'

export function md5(input: string): string {
  return blueMd5(input)
}

export function base64(input: string): string {
  return btoa(unescape(encodeURIComponent(input)))
}
