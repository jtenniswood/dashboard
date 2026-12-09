// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import CardContextMenu from './CardContextMenu.vue'
import Dashboard from './Dashboard.vue'

it('discards a cancelled draft and removal confirmation when reopening the same card', async () => {
	const card = { id: 'example-card', name: 'Example', url: 'https://example.org', icon: '' }
	vi.stubGlobal('fetch', async () => Response.json({ links: [card], widgets: [], drives: [] }))
	const wrapper = mount(Dashboard, {
		global: {
			stubs: {
				Draggable: true,
				BIcon: true,
				BModal: { template: '<div><slot /></div>' },
				BField: { template: '<div><slot /></div>' },
				BButton: { template: '<button type="button"><slot /></button>' },
			},
		},
	})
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
