// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import CardContextMenu from './CardContextMenu.vue'
import Dashboard from './Dashboard.vue'

function mountDashboard() {
	return mount(Dashboard, {
		global: {
			stubs: {
				Draggable: true,
				RadialBar: true,
				BIcon: true,
				BModal: { template: '<div><slot /></div>' },
				BField: { template: '<div><slot /></div>' },
				BButton: { template: '<button type="button"><slot /></button>' },
			},
		},
	})
}

it('discards a cancelled draft and removal confirmation when reopening the same card', async () => {
	const card = { id: 'example-card', name: 'Example', url: 'https://example.org', icon: '' }
	vi.stubGlobal('fetch', async () => Response.json({ links: [card], widgets: [], drives: [] }))
	const wrapper = mountDashboard()
	try {
		await flushPromises()
		const menu = wrapper.getComponent(CardContextMenu)
		const button = label => wrapper.findAll('button').find(item => item.text() === label)
		menu.vm.$emit('edit', card)
		await flushPromises()
		await wrapper.get('#card-name').setValue('Discard this')
		await button('Remove').trigger('click')
		expect(button('Confirm removal')).toBeDefined()
		await button('Cancel').trigger('click')
		menu.vm.$emit('edit', card)
		await flushPromises()
		expect(wrapper.get('#card-name').element.value).toBe('Example')
		expect(button('Remove')).toBeDefined()
	} finally {
		wrapper.unmount()
		vi.unstubAllGlobals()
	}
})

it.each([
	[[], []],
	[['system'], ['/api/metrics']],
	[['network'], ['/api/metrics']],
	[['storage'], ['/api/metrics', '/api/inventory']],
])('polls only the enabled widgets %j while visible', async (widgets, endpoints) => {
	vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
	const request = vi.fn(async () => Response.json({ links: [], widgets, drives: [], ramTotal: 1024 }))
	vi.stubGlobal('fetch', request)
	const wrapper = mountDashboard()
	const requested = () => request.mock.calls.map(call => call[0])
	try {
		await flushPromises()
		expect(requested()).toEqual(['/api/dashboard', ...endpoints])
		request.mockClear()
		await vi.advanceTimersByTimeAsync(5000)
		expect(requested()).toEqual(endpoints)

		request.mockClear()
		hidden.mockReturnValue(true)
		document.dispatchEvent(new Event('visibilitychange'))
		await flushPromises()
		await vi.advanceTimersByTimeAsync(15000)
		expect(requested()).toEqual([])

		hidden.mockReturnValue(false)
		document.dispatchEvent(new Event('visibilitychange'))
		await flushPromises()
		expect(requested()).toEqual(endpoints)
	} finally {
		wrapper.unmount()
		hidden.mockRestore()
		vi.useRealTimers()
		vi.unstubAllGlobals()
	}
})

it('keeps a single refresh in flight across quick tab switches and clears the timer on unmount', async () => {
	vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
	let finishRequest
	const pending = new Promise((resolve) => {
		finishRequest = resolve
	})
	const request = vi.fn()
		.mockResolvedValueOnce(Response.json({ links: [], widgets: ['system'] }))
		.mockReturnValueOnce(pending)
		.mockResolvedValueOnce(Response.json({ ramTotal: 1024 }))
	vi.stubGlobal('fetch', request)
	const wrapper = mountDashboard()
	try {
		await flushPromises()
		for (const value of [true, false]) {
			hidden.mockReturnValue(value)
			document.dispatchEvent(new Event('visibilitychange'))
			await flushPromises()
		}
		expect(request).toHaveBeenCalledTimes(2)
		finishRequest(Response.json({ ramTotal: 1024 }))
		await flushPromises()
		await vi.advanceTimersByTimeAsync(5000)
		expect(request).toHaveBeenCalledTimes(3)
		wrapper.unmount()
		await vi.advanceTimersByTimeAsync(5000)
		expect(request).toHaveBeenCalledTimes(3)
	} finally {
		hidden.mockRestore()
		vi.useRealTimers()
		vi.unstubAllGlobals()
	}
})

it('shows failed disk readings as unavailable and recovers without reloading', async () => {
	vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
	let online = false
	vi.stubGlobal('fetch', async (path) => {
		if (path === '/api/dashboard')
			return Response.json({ links: [], widgets: ['storage'] })
		if (!online)
			return new Response(null, { status: 503 })
		if (path === '/api/metrics')
			return Response.json({ diskUsed: 25, diskTotal: 100 })
		return Response.json({
			drives: [
				null,
				{ name: 'Docker data' },
				{ name: 'Offline', total: 50, used: 100 },
				{ name: 'Backup' },
				{ name: 'Backup', total: 100, used: 50 },
			],
		})
	})
	const wrapper = mountDashboard()
	try {
		await flushPromises()
		expect(wrapper.get('.storage-widget').text()).toContain('Capacity unavailable')
		online = true
		await vi.advanceTimersByTimeAsync(5000)
		await flushPromises()
		const drives = wrapper.findAll('.drive')
		expect(drives.map(drive => drive.get('.drive-name').text())).toEqual(['Offline', 'Backup', 'Docker data'])
		expect(drives[0].text()).toContain('Capacity unavailable')
		expect(drives[1].text()).toContain('Used: 50%')
		expect(drives[2].text()).toContain('Used: 25%')
	} finally {
		wrapper.unmount()
		vi.useRealTimers()
		vi.unstubAllGlobals()
	}
})
