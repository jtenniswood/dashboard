import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

async function withDashboard(run) {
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
		await run({ dir, file, save, load: async () => (await fetch(url)).json() })
	} finally {
		const closed = once(server, 'close')
		if (server.kill())
			await closed
		rmSync(dir, { recursive: true })
	}
}

it('migrates old settings and preserves the last valid save on rejected requests', async () => {
	await withDashboard(async ({ file, save, load }) => {
		const initial = await load()
		expect(initial).toEqual({ revision: 4, wallpaper: 'wallpaper01', widgets: ['system', 'storage'], links: [] })
		const updated = { ...initial, wallpaper: 'wallpaper02' }
		const saved = { ...updated, revision: 5 }
		expect(await (await save(updated)).json()).toEqual(saved)
		expect((await save(initial)).status).toBe(409)
		expect((await save({ ...saved, wallpaper: ['wallpaper01'] })).status).toBe(400)
		expect((await save({ ...saved, extra: '界'.repeat(3 * 1024 * 1024) })).status).toBe(413)
		expect(await load()).toEqual(saved)
		expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(saved)
	})
})

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'

it.each(['icon', 'iconSource'])('keeps other edits working when the stored %s file is missing', async (field) => {
	await withDashboard(async ({ dir, load, save }) => {
		const card = {
			id: 'stored-card',
			name: 'Example',
			url: 'https://example.org',
			icon: png,
			iconSource: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
		}
		const created = await save({ ...await load(), links: [card] })
		expect(created.status).toBe(200)
		const settings = await created.json()
		const [saved] = settings.links
		expect(saved.icon).toMatch(/^\/api\/icons\/[a-f0-9]{64}\.png$/)
		expect(saved.iconSource).toMatch(/^[a-f0-9]{64}\.svg$/)
		const path = join(dir, 'icons', saved[field].split('/').pop())
		renameSync(path, `${path}.offline`)

		const copy = { ...saved, id: 'another-card' }
		expect((await save({ ...settings, links: [copy] })).status).toBe(400)
		const missing = saved[field].replace(/[a-f0-9]{64}/, '0'.repeat(64))
		const replacement = { ...saved, [field]: missing }
		expect((await save({ ...settings, links: [replacement] })).status).toBe(400)
		const updated = await save({ ...settings, wallpaper: 'wallpaper03' })
		expect(updated.status).toBe(200)
		const result = await updated.json()
		expect(result.links).toEqual([saved])
		expect(result.wallpaper).toBe('wallpaper03')

		renameSync(`${path}.offline`, path)
		expect((await save({ ...result, links: [saved, copy] })).status).toBe(200)
	})
})
