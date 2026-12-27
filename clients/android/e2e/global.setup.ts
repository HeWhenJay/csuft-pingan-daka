import { createServer } from 'vite'

export default async function globalSetup() {
  const server = await createServer({
    server: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      // No hot reload during tests. Watching Android and Gradle caches delays the first page.
      watch: null,
    },
  })

  await server.listen()

  return async () => {
    await server.close()
  }
}
