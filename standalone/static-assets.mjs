import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

const compress = promisify(gzip)
const cache = new Map()

async function prepare(path) {
	const bytes = await readFile(path)
	// Both encodings represent the same content. A weak validator lets a
	// browser revalidate either without depending on filesystem timestamps.
	const etag = `W/"${createHash('sha256').update(bytes).digest('base64url')}"`
	if (bytes.length >= 1024 && /\.(?:css|html|js|svg|txt|webmanifest)$/.test(path)) {
		const compressed = await compress(bytes)
		if (compressed.length < bytes.length)
			return { etag, compressed, bytes }
	}
	return { etag, bytes }
}

// Only bundled files enter the cache. Keep the validator and compressed
// variant, and share pending compression work between simultaneous requests.
export function staticAsset(path, file) {
	const version = `${file.ino}:${file.size}:${file.mtimeMs}:${file.ctimeMs}`
	const cached = cache.get(path)
	if (cached?.version === version)
		return cached.result
	const entry = { version, result: prepare(path) }
	cache.set(path, entry)
	// The first callers can reuse the bytes we just read. Later uncompressed
	// responses stream from disk so wallpapers do not stay in memory.
	entry.result.then(({ etag, compressed }) => {
		entry.result = { etag, compressed }
	}, () => {
		if (cache.get(path) === entry)
			cache.delete(path)
	})
	return entry.result
}

export function selectEncoding(header = '', hasGzip) {
	const weights = new Map()
	for (const entry of header.toLowerCase().split(',')) {
		const [name, weight] = entry.trim().split(/\s*;\s*q\s*=\s*/)
		weights.set(name, weight === undefined ? 1 : Number(weight))
	}
	const quality = weights.get('gzip') ?? weights.get('*') ?? 0
	const identity = weights.get('identity')
	if (hasGzip && quality > 0 && quality >= (identity ?? 0))
		return 'gzip'
	// Identity is permitted by default unless explicitly excluded.
	if (identity === 0 || (identity === undefined && weights.get('*') === 0))
		return null
	return 'identity'
}

export function matchesTag(header, etag) {
	if (!header)
		return false
	return header.split(',').some((tag) => {
		const value = tag.trim()
		return value === '*' || value.replace(/^W\//, '') === etag.replace(/^W\//, '')
	})
}
