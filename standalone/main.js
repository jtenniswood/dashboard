import { createApp } from 'vue'
// The package entry point bundles every Buefy component, even with named imports.
import Button from 'buefy/dist/esm/button'
import Field from 'buefy/dist/esm/field'
import Icon from 'buefy/dist/esm/icon'
import Modal from 'buefy/dist/esm/modal'
import Dashboard from './Dashboard.vue'
import '@/assets/scss/dashboard.scss'

createApp(Dashboard)
	.use(Button)
	.use(Field)
	.use(Icon)
	.use(Modal)
	.mount('#app')
