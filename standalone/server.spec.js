import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('migrates old settings and preserves the last valid save on rejected requests', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'dashboard-test-'))
	const file = join(dir, 'dashboard.json')
	writeFileSync(file, JSON.stringify({
		revision: 4,
		wallpaper: 'retired',
		widgets: ['clock', 'system', 'storage', 'network'],
		links: [],
	}))
	const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
		env: { ...process.env, DATA_DIR: dir, PORT: '0', DASHBOARD_HOST: '127.0.0.1' },
		stdio: ['ignore', 'pipe', 'inherit'],
	})
	try {
		const [message] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(3000) })
		const port = message.toString().match(/port (\d+)/)[1]
		const url = `http://127.0.0.1:${port}/api/dashboard`
		const save = data => fetch(url, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(data),
		})
		const initial = await (await fetch(url)).json()
		expect(initial).toEqual({ revision: 4, wallpaper: 'wallpaper01', widgets: ['system', 'storage'], links: [] })
		const updated = { ...initial, wallpaper: 'wallpaper02' }
		const saved = { ...updated, revision: 5 }
		expect(await (await save(updated)).json()).toEqual(saved)
		expect((await save(initial)).status).toBe(409)
		expect((await save({ ...saved, wallpaper: ['wallpaper01'] })).status).toBe(400)
		expect((await save({ ...saved, extra: '界'.repeat(3 * 1024 * 1024) })).status).toBe(413)
		expect(await (await fetch(url)).json()).toEqual(saved)
		expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(saved)
	} finally {
		const closed = once(server, 'close')
		if (server.kill())
			await closed
		rmSync(dir, { recursive: true })
	}
})
