// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { siteIcons } from './site-icons.js'

it.each([
	[200, 'application/octet-stream'],
	[404, 'text/html'],
])('stops downloading unusable icon lookup responses (%i %s)', async (status, type) => {
	const cancel = vi.fn()
	const body = new ReadableStream({ cancel })
	const request = vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': type } }))
	vi.stubGlobal('fetch', request)
	try {
		const url = `https://example.com/${status}`
		const candidates = await siteIcons(url)
		expect(cancel).toHaveBeenCalledOnce()
		expect(candidates).toContain('https://example.com/favicon.ico')
	} finally {
		vi.unstubAllGlobals()
	}
})

it('reads HTML icon declarations once and keeps the standard fallbacks', async () => {
	const html = '<head><base href="/assets/"><link rel="icon" href="logo.png"></head>'
	const request = vi.fn(async () => new Response(html, { headers: { 'Content-Type': 'Text/HTML; charset=UTF-8' } }))
	vi.stubGlobal('fetch', request)
	try {
		const candidates = await siteIcons('https://example.com/page?private=1')
		expect(candidates[0]).toBe('https://example.com/assets/logo.png')
		expect(candidates).toContain('https://example.com/favicon.ico')
		expect(await siteIcons('https://example.com/page#section')).toEqual(candidates)
		expect(request).toHaveBeenCalledOnce()
		expect(request.mock.calls[0][0]).toBe('https://example.com/page')
	} finally {
		vi.unstubAllGlobals()
	}
})
