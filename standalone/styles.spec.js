import { compile } from 'sass'
import { expect, it } from 'vitest'

const templates = import.meta.glob('./*.vue', { eager: true, query: '?raw', import: 'default' })

it('builds dashboard styles without Sass warnings and covers the icons in its templates', () => {
	const warnings = []
	const { css } = compile('src/assets/scss/dashboard.scss', {
		loadPaths: ['node_modules', 'src/assets'],
		quietDeps: true,
		logger: { warn: message => warnings.push(message) },
	})
	expect(warnings).toEqual([])

	// New toolbar icons need a selector and a regenerated font subset.
	for (const template of Object.values(templates)) {
		for (const [, icon] of template.matchAll(/\sicon(?:-left|-right)?="([^"]+)"/g)) {
			expect(css, `Add ${icon} to _dashboard-icons.scss and regenerate the font`).toContain(`.mdi-${icon}::before`)
		}
	}
})
