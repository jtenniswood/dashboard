import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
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
	const app = join(dir, 'standalone')
	const dist = join(dir, 'dist')
	mkdirSync(app)
	mkdirSync(dist)
	for (const name of ['server.mjs', 'static-assets.mjs', 'metrics.mjs', 'wallpapers.mjs'])
		copyFileSync(fileURLToPath(new URL(name, import.meta.url)), join(app, name))
	const server = spawn(process.execPath, [join(app, 'server.mjs')], {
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
		await run({ dir, dist, url, file, save, load: async () => (await fetch(url)).json() })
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

// Node's fetch decompresses responses automatically. Read the actual wire bytes.
function request(url, headers = {}, method = 'GET') {
	return new Promise((resolve, reject) => {
		get(url, { headers, method }, (response) => {
			const chunks = []
			response.on('data', chunk => chunks.push(chunk))
			response.on('error', reject)
			response.on('end', () => resolve({
				status: response.statusCode,
				headers: response.headers,
				body: Buffer.concat(chunks),
			}))
		}).on('error', reject)
	})
}

it('serves smaller text downloads while preserving the original representation', async () => {
	await withDashboard(async ({ dist, url }) => {
		const content = Buffer.from('.card { color: white; }\n'.repeat(200))
		writeFileSync(join(dist, 'app.1234abcd.css'), content)
		const path = new URL('/app.1234abcd.css', url)
		const headers = { 'Accept-Encoding': 'br, GZip;q=0.8' }
		const [compressed, simultaneous] = await Promise.all([request(path, headers), request(path)])
		expect(simultaneous.body).toEqual(content)
		expect(simultaneous.headers.etag).toBe(compressed.headers.etag)
		expect(simultaneous.headers.vary).toBe('Accept-Encoding')
		expect(compressed.headers['content-encoding']).toBe('gzip')
		expect(compressed.headers.vary).toBe('Accept-Encoding')
		expect(compressed.headers['cache-control']).toContain('immutable')
		expect(compressed.headers['content-type']).toContain('text/css')
		expect(compressed.body.length).toBeLessThan(content.length)
		expect(gunzipSync(compressed.body)).toEqual(content)
		const revalidated = await request(path, { 'If-None-Match': compressed.headers.etag })
		expect(revalidated.status).toBe(304)
		expect(revalidated.headers.vary).toBe('Accept-Encoding')
		const excluded = await request(path, { 'Accept-Encoding': 'gzip;q=0, identity;q=0' })
		expect(excluded.status).toBe(406)
		const head = await request(path, headers, 'HEAD')
		expect(head.body.length).toBe(0)
		expect(head.headers['content-length']).toBe(String(compressed.body.length))
		expect(head.headers['content-encoding']).toBe('gzip')
		for (const encoding of ['', 'br', 'gzip;q=0, *;q=1', 'gzip;q=0.2, identity;q=1']) {
			const plain = await request(path, { 'Accept-Encoding': encoding })
			expect(plain.headers['content-encoding']).toBeUndefined()
			expect(plain.body).toEqual(content)
		}
	})
})

it('reuses unchanged assets, invalidates replacements and never caches dashboard data', async () => {
	await withDashboard(async ({ dist, url }) => {
		const path = new URL('/wallpaper.jpg', url)
		const file = join(dist, 'wallpaper.jpg')
		writeFileSync(file, 'original')
		const first = await request(path, { 'Accept-Encoding': 'gzip' })
		expect(first.headers['content-encoding']).toBeUndefined()
		expect(first.headers['cache-control']).toBe('no-cache')
		expect(first.headers.etag).toBeTruthy()
		const headers = { 'If-None-Match': `"other", ${first.headers.etag}` }
		const cached = await request(path, headers)
		expect(cached.status).toBe(304)
		expect(cached.body.length).toBe(0)
		writeFileSync(join(dist, 'replacement'), 'modified')
		renameSync(join(dist, 'replacement'), file)
		const changed = await request(path, headers)
		expect(changed.status).toBe(200)
		expect(changed.body.toString()).toBe('modified')
		expect(changed.headers.etag).not.toBe(first.headers.etag)
		const live = await request(url, { 'If-None-Match': '*' })
		expect(live.status).toBe(200)
		expect(live.headers['cache-control']).toBe('no-store')
		expect((await request(new URL('/missing.js', url))).status).toBe(404)
	})
})
