// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import CardEditor from './CardEditor.vue'

const card = { id: 'example-card', name: 'Example', url: 'https://example.org', icon: '' }

function editor(props = {}) {
	return mount(CardEditor, {
		props: { card, canRemove: true, ...props },
		global: {
			stubs: {
				BField: { template: '<div><slot /></div>' },
				BButton: { template: '<button type="button"><slot /></button>' },
			},
		},
	})
}

it.each(['', 'https://example.org/logo.png', `/api/icons/${'a'.repeat(64)}.png`])('can dismiss a failed upload and keep the previous icon %s', async (icon) => {
	const wrapper = editor({ card: { ...card, icon } })
	try {
		await wrapper.get('#card-name').setValue('Edited')
		const input = wrapper.get('#card-icon-file')
		Object.defineProperty(input.element, 'files', { value: [new File(['bad'], 'bad.txt', { type: 'text/plain' })] })
		await input.trigger('change')
		expect(wrapper.get('[role="alert"]').text()).toContain('Could not read')
		await wrapper.get('form').trigger('submit')
		expect(wrapper.emitted('save')).toBeUndefined()
		await wrapper.get('[role="alert"] button').trigger('click')
		await wrapper.get('form').trigger('submit')
		expect(wrapper.emitted('save')[0][0]).toMatchObject({ name: 'Edited', icon })
	} finally {
		wrapper.unmount()
	}
})

it('requires fresh removal confirmation after editing a field', async () => {
	const wrapper = editor()
	try {
		const remove = wrapper.get('.modal-card-foot button')
		await remove.trigger('click')
		expect(remove.text()).toBe('Confirm removal')
		await wrapper.get('#card-name').setValue('Changed my mind')
		await remove.trigger('click')
		expect(wrapper.emitted('remove')).toBeUndefined()
		await remove.trigger('click')
		expect(wrapper.emitted('remove')).toHaveLength(1)
	} finally {
		wrapper.unmount()
	}
})

it('prevents pending saves from silently losing subsequent edits', async () => {
	const wrapper = editor({ saving: true })
	try {
		for (const input of wrapper.findAll('input'))
			expect(input.element.disabled).toBe(true)
		await wrapper.get('form').trigger('submit')
		expect(wrapper.emitted('save')).toBeUndefined()
	} finally {
		wrapper.unmount()
	}
})
