import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { loadMaterialSymbols } from './material-icon.js'

afterEach(() => vi.unstubAllGlobals())

it('retries a damaged icon catalogue and shares a single valid copy between callers', async () => {
	const source = readFileSync(new URL('../public/material-symbols/rounded-codepoints.txt', import.meta.url), 'utf8')
	const request = vi.fn()
		.mockResolvedValueOnce(new Response('<html>Proxy error</html>'))
		.mockResolvedValueOnce(new Response('language ffffff'))
		.mockResolvedValueOnce(new Response(source))
	vi.stubGlobal('fetch', request)
	vi.stubGlobal('document', { fonts: { load: async () => [{}] } })

	await expect(loadMaterialSymbols()).rejects.toThrow()
	await expect(loadMaterialSymbols()).rejects.toThrow()
	const [first, second] = await Promise.all([loadMaterialSymbols(), loadMaterialSymbols()])
	expect(request).toHaveBeenCalledTimes(3)
	expect(first).toBe(second)
	expect(first.icons[0].name).toBe('language')
	expect(first.icons.map(icon => icon.name).sort()).toEqual(source.trim().split('\n').map(line => line.split(' ')[0]).sort())
	expect(first.byName.get('photo_camera').label).toBe('photo camera')
	expect(first.byName.get('language').glyph).toBe('\uEA07')
})
