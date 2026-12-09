import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { sampleMetrics } from './metrics.mjs'

it('keeps reporting system metrics and recovers after a disk read fails', () => {
	vi.useFakeTimers()
	const dir = mkdtempSync(join(tmpdir(), 'dashboard-metrics-'))
	try {
		const drive = join(dir, 'drive')
		const read = sampleMetrics(drive)
		expect(read().diskTotal).toBeNull()
		expect(read().ramTotal).toBeGreaterThan(0)
		mkdirSync(drive)
		vi.advanceTimersByTime(2000)
		expect(read().diskTotal).toBeGreaterThan(0)
	} finally {
		vi.useRealTimers()
		rmSync(dir, { recursive: true })
	}
})
