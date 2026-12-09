<template>
	<div class="dashboard is-dark-bg" @contextmenu="openWallpaperMenu">
		<div ref="wallpaperSurface" class="wallpaper" :style="{ backgroundImage: 'url(' + wallpaperImage(wallpaper) + ')' }"
			:tabindex="state ? 0 : -1" role="button" aria-label="Change wallpaper"
			@keydown.enter.prevent="showWallpaperPicker" @keydown.space.prevent="showWallpaperPicker"
			@keydown.shift.f10.prevent="openWallpaperMenu" @keydown.context-menu.prevent="openWallpaperMenu"></div>
		<h1 class="is-sr-only">Dashboard</h1>
		<main v-if="state" class="dashboard-layout">
			<aside class="widget-column" aria-label="Widgets">
				<section v-for="widget in state.widgets" :key="widget" class="widget has-text-white" :class="widget + '-widget'">
					<div class="blur-background"></div>
					<div class="widget-content">
						<h2 class="widget-title">{{ widgetNames[widget] }}</h2>
						<template v-if="widget === 'storage'">
							<p v-if="!drives.length" class="mt-2">Reading drive capacities…</p>
							<div v-for="drive in drives" :key="drive.name" class="drive">
								<div class="drive-details">
									<img :src="storageIcon" alt="" width="64" height="64">
									<div>
										<p class="drive-name">{{ drive.name }}</p>
										<template v-if="drive.total">
											<p class="drive-reading">Used: {{ Math.round(driveUsage(drive)) }}%</p>
											<p class="drive-reading">Total: {{ driveSize(drive.total) }}</p>
										</template>
										<p v-else>Capacity unavailable</p>
									</div>
								</div>
								<progress v-if="drive.total" class="drive-progress" :value="driveUsage(drive)" max="100" :aria-label="drive.name + ' used'"></progress>
							</div>
						</template>
						<p v-else-if="!metrics" class="mt-2">{{ metricsUnavailable ? 'Metrics unavailable' : 'Reading metrics…' }}</p>
						<div v-else-if="widget === 'system'" class="columns is-mobile mt-1">
							<div class="column is-half"><RadialBar :percent="metrics.cpuPercent" :extend-content="cpuCountLabel" :circle-background-color="gaugeTrack" label="CPU" /></div>
							<div class="column is-half"><RadialBar :percent="metrics.ramPercent" :extend-content="size(metrics.ramTotal)" :circle-background-color="gaugeTrack" label="RAM" /></div>
						</div>
						<template v-else-if="metrics.network">
							<svg v-if="networkHistory.length > 1" class="network-chart" viewBox="0 0 200 70" preserveAspectRatio="none" aria-hidden="true">
								<polyline :points="networkLine('down')" class="download-line" />
								<polyline :points="networkLine('up')" class="upload-line" />
							</svg>
							<div class="is-flex is-flex-wrap-wrap network-rates mt-3 is-size-7">
								<span><b-icon icon="arrow-up" size="is-small" /> {{ size(metrics.network.up) }}/s</span>
								<span><b-icon icon="arrow-down" size="is-small" /> {{ size(metrics.network.down) }}/s</span>
							</div>
						</template>
						<p v-else class="mt-2">Network metrics unavailable</p>
					</div>
				</section>
			</aside>

			<section class="main-column" aria-labelledby="app-heading">
				<h2 id="app-heading" class="app-heading">App</h2>
				<Draggable class="app-grid" :class="{ 'can-reorder': state.links.length > 1 }"
					:model-value="pendingOrder ?? state.links" item-key="id" draggable=".web-card"
					:disabled="busy || cardOpen || wallpaperOpen || state.links.length < 2"
					:invert-swap="true" :inverted-swap-threshold="1"
					:force-fallback="true" :fallback-on-body="true" :fallback-tolerance="5" :delay-on-touch-only="true" :delay="180"
					:touch-start-threshold="5" filter=".card-action, .add-card" :prevent-on-filter="false"
					ghost-class="card-drop-position" fallback-class="card-drag-preview"
					@start="prepareDragPreview" @end="dragging = false" @update:model-value="reorderCards">
					<template #item="{ element: card }">
						<article class="app-card common-card web-card" @contextmenu.prevent="openContextMenu($event, card)"
							@keydown="openContextMenuFromKey($event, card)">
							<div class="web-card-surface">
								<div class="blur-background"></div>
								<a class="app-link" :href="card.url" target="_blank" rel="noopener noreferrer" draggable="false">
									<CardIcon :address="card.url" :icon="card.icon" :created="!!card.iconDesign" />
									<span class="one-line">{{ card.name }}</span>
								</a>
							</div>
							<button type="button" class="plain-button card-action" :aria-label="'Edit ' + card.name" :disabled="busy" @click="openCard(card)">
								<b-icon icon="dots-horizontal" />
							</button>
						</article>
					</template>
					<template #footer>
						<button type="button" class="app-card common-card add-card" :disabled="busy" @click="openCard()"
							@contextmenu.prevent="openContextMenu($event)" @keydown="openContextMenuFromKey($event)">
							<div class="blur-background"></div>
							<span class="app-link"><span class="add-symbol" aria-hidden="true">+</span><span>Add card</span></span>
						</button>
					</template>
				</Draggable>
				<p v-if="error && !cardOpen && !wallpaperOpen" class="has-text-white mt-3" role="alert">{{ error }}</p>
			</section>
		</main>
		<p v-else class="container has-text-white" role="status">
			{{ error || 'Loading dashboard…' }}
			<button v-if="error" type="button" class="button is-small ml-2" @click="load">Retry</button>
		</p>

		<CardContextMenu ref="contextMenu" @edit="openCard" @move="moveCard" @wallpaper="showWallpaperPicker" @recolour="recolourCard" />

		<b-modal v-model="cardOpen" :destroy-on-hide="false" has-modal-card :can-cancel="!saving" aria-role="dialog" aria-modal aria-label="Edit dashboard card">
			<CardEditor v-if="cardOpen && editingCard" :key="editingCard.id" :card="editingCard"
				:can-remove="webIndex >= 0" :can-move-earlier="webIndex > 0"
				:can-move-later="webIndex < state.links.length - 1" :error="error" :saving="saving"
				@save="saveCard" @cancel="cardOpen = false" @remove="deleteCard" @move="moveCard(editingCard.id, $event)" />
		</b-modal>
		<b-modal v-model="wallpaperOpen" :destroy-on-hide="false" has-modal-card :can-cancel="!saving" aria-role="dialog" aria-modal aria-label="Change wallpaper">
			<div class="modal-card wallpaper-picker">
				<header class="modal-card-head"><h2 class="modal-card-title">Change wallpaper</h2></header>
				<section class="modal-card-body">
					<div class="wallpaper-grid">
						<button v-for="(label, id) in wallpapers" :key="id" class="wallpaper-choice" type="button"
							:aria-pressed="id === wallpaper" :disabled="saving" @click="chooseWallpaper(id)">
							<img :src="wallpaperImage(id)" alt="">
							<span>{{ label }}</span>
						</button>
					</div>
					<p v-if="error" class="has-text-danger mt-3" role="alert">{{ error }}</p>
				</section>
				<footer class="modal-card-foot modal-actions">
					<div class="right-actions">
						<b-button :disabled="saving" @click="wallpaperOpen = false">Cancel</b-button>
					</div>
				</footer>
			</div>
		</b-modal>
	</div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { nanoid } from 'nanoid'
// The default UMD build bundles a second set of browser polyfills.
import Draggable from 'vuedraggable/src/vuedraggable.js'
import CardContextMenu from './CardContextMenu.vue'
import CardEditor from './CardEditor.vue'
import CardIcon from './CardIcon.vue'
import { wallpapers } from './wallpapers.mjs'
import { drawMaterialIcon, loadMaterialSymbols } from './material-icon.js'
import RadialBar from '@/components/widgets/RadialBar.vue'
import storageIcon from '@/assets/img/storage/storage.svg'

const gaugeTrack = 'rgb(145 158 170 / 32%)'
const widgetNames = { system: 'System', storage: 'Storage', network: 'Network status' }
const state = ref(null)
const metrics = ref(null)
const networkHistory = ref([])
const metricsUnavailable = ref(false)
const error = ref('')
const saving = ref(false)
const recolouring = ref(false)
const busy = computed(() => saving.value || recolouring.value)
const cardOpen = ref(false)
const wallpaperOpen = ref(false)
const wallpaperSurface = ref(null)
const editingCard = ref(null)
const pendingOrder = ref(null)
const contextMenu = ref(null)
let dragging = false
const hostDrives = ref([])
const webIndex = computed(() => state.value?.links.findIndex(link => link.id === editingCard.value?.id) ?? -1)
const cpuCountLabel = computed(() => {
	const cores = metrics.value?.cpuCores
	if (!cores) return ''
	return cores === 1 ? '1 core' : `${cores} cores`
})
const drives = computed(() => {
	if (!metrics.value && !metricsUnavailable.value) return hostDrives.value
	const docker = driveReading('Docker data', metrics.value?.diskTotal, metrics.value?.diskUsed)
	return [...hostDrives.value, docker]
})
const wallpaper = computed(() => state.value?.wallpaper || 'wallpaper01')
const visible = ref(!document.hidden)
let refreshing = false

async function load() {
	error.value = ''
	try {
		const response = await fetch('/api/dashboard')
		if (!response.ok) throw new Error('Could not load the dashboard.')
		state.value = await response.json()
	} catch {
		error.value = 'Could not load the dashboard.'
	}
}

async function refreshMetrics() {
	try {
		const response = await fetch('/api/metrics', { signal: AbortSignal.timeout(4500) })
		if (!response.ok) throw new Error()
		metrics.value = await response.json()
		metricsUnavailable.value = false
		if (metrics.value.network && state.value.widgets.includes('network')) {
			networkHistory.value = [...networkHistory.value.slice(-24), metrics.value.network]
		}
	} catch {
		metrics.value = null
		metricsUnavailable.value = true
	}
}

function networkLine(direction) {
	const points = networkHistory.value
	const max = Math.max(1, ...points.flatMap(({ up, down }) => [up, down]))
	return points.map((point, index) => `${200 * index / (points.length - 1)},${68 - 65 * point[direction] / max}`).join(' ')
}

function size(bytes) {
	const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
	const unit = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log2(Math.max(1, bytes)) / 10)))
	return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`
}

const capacityNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

function driveReading(name, total, used) {
	if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(used) || used < 0 || used > total) return { name }
	return { name, total, used }
}

function driveUsage(drive) {
	return 100 * (drive.used / drive.total)
}

function driveSize(bytes) {
	const gigabytes = bytes / 1_000_000_000
	if (gigabytes >= 1000) return `${capacityNumber.format(gigabytes / 1000)} TB`
	return `${capacityNumber.format(Math.round(gigabytes))} GB`
}

async function save(patch) {
	if (saving.value) return false
	saving.value = true
	error.value = ''
	try {
		const response = await fetch('/api/dashboard', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...state.value, ...patch }),
		})
		const result = await response.json()
		if (!response.ok) throw new Error(result.error)
		state.value = result
		return true
	} catch (failure) {
		error.value = failure.message || 'Could not save dashboard changes.'
		return false
	} finally {
		saving.value = false
	}
}

async function refreshDrives() {
	try {
		const response = await fetch('/api/inventory', { signal: AbortSignal.timeout(4500) })
		if (!response.ok) throw new Error()
		const { drives } = await response.json()
		const readings = new Map()
		for (const drive of drives) {
			if (typeof drive?.name !== 'string') continue
			const name = drive.name.trim()
			if (!name || name === 'Docker data') continue
			readings.set(name, driveReading(name, drive.total, drive.used))
		}
		hostDrives.value = [...readings.values()]
	} catch {
		hostDrives.value = []
	}
}

function openCard(card) {
	error.value = ''
	editingCard.value = card ? { ...card } : { id: nanoid(), name: '', url: '', icon: '' }
	cardOpen.value = true
}

async function saveCard(card) {
	const links = [...state.value.links]
	if (webIndex.value >= 0) links[webIndex.value] = card
	else links.push(card)
	if (await save({ links })) cardOpen.value = false
}

async function deleteCard() {
	const links = state.value.links.filter(link => link.id !== editingCard.value.id)
	if (await save({ links })) cardOpen.value = false
}

function prepareDragPreview() {
	dragging = true
	contextMenu.value.close()
	const preview = document.body.querySelector(':scope > .card-drag-preview')
	if (!preview) return
	preview.inert = true
	const [x, y] = preview.style.transformOrigin.split(' ')
	preview.style.setProperty('--grab-x', x)
	preview.style.setProperty('--grab-y', y)
}

async function reorderCards(links) {
	if (saving.value) return
	pendingOrder.value = links
	try {
		await save({ links })
	} finally {
		pendingOrder.value = null
	}
}

async function recolourCard(id, colour) {
	const card = state.value.links.find(link => link.id === id)
	if (!card?.iconDesign || card.iconDesign.colour === colour || busy.value) return
	error.value = ''
	recolouring.value = true
	try {
		const library = await loadMaterialSymbols()
		const symbol = library.byName.get(card.iconDesign.symbol)
		if (!symbol) throw new Error()
		const icon = drawMaterialIcon(symbol.glyph, colour)
		const iconDesign = { ...card.iconDesign, colour }
		await save({ links: state.value.links.map(link => link.id === id ? { ...link, icon, iconDesign } : link) })
	} catch {
		error.value = 'Could not change the icon colour.'
	} finally {
		recolouring.value = false
	}
}

function openContextMenu(event, card) {
	if (dragging || busy.value || cardOpen.value || wallpaperOpen.value || event.pointerType === 'touch') return
	const links = state.value.links
	const index = links.findIndex(link => link.id === card?.id)
	contextMenu.value.open(event, {
		card,
		label: card?.name ?? 'Add card',
		canMoveEarlier: index > 0,
		canMoveLater: index >= 0 && index < links.length - 1,
	})
}

function openContextMenuFromKey(event, card) {
	if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
	event.preventDefault()
	openContextMenu(event, card)
}

function wallpaperImage(id) {
	return `/img/wallpaper/${id}.jpg`
}

function openWallpaperMenu(event) {
	if (!state.value || dragging || busy.value || cardOpen.value || wallpaperOpen.value) return
	if (event.type !== 'keydown' && (event.defaultPrevented || event.target.closest('.widget, a, button, .app-card'))) return
	event.preventDefault()
	contextMenu.value.open(event, { wallpaper: true, opener: wallpaperSurface.value, label: 'Background' })
}

function showWallpaperPicker() {
	if (!state.value || dragging || cardOpen.value) return
	error.value = ''
	wallpaperOpen.value = true
}

async function chooseWallpaper(id) {
	if (id === wallpaper.value || await save({ wallpaper: id })) wallpaperOpen.value = false
}

async function moveCard(id, offset) {
	const links = [...state.value.links]
	const index = links.findIndex(link => link.id === id)
	const to = index + offset
	if (index < 0 || to < 0 || to >= links.length) return
	const [link] = links.splice(index, 1)
	links.splice(to, 0, link)
	await save({ links })
}

async function refreshWidgets() {
	// Switching back to the tab can happen before the previous request finishes.
	if (refreshing) return
	refreshing = true
	try {
		const requests = [refreshMetrics()]
		if (state.value.widgets.includes('storage')) requests.push(refreshDrives())
		await Promise.all(requests)
	} finally {
		refreshing = false
	}
}

function updateVisibility() {
	visible.value = !document.hidden
}

watch(() => visible.value && state.value?.widgets.length > 0, (active, previous, onCleanup) => {
	if (!active) return
	refreshWidgets()
	const timer = setInterval(refreshWidgets, 5000)
	onCleanup(() => clearInterval(timer))
})

onMounted(() => {
	document.addEventListener('visibilitychange', updateVisibility)
	load()
})
onUnmounted(() => document.removeEventListener('visibilitychange', updateVisibility))
</script>

<style lang="scss">
.dashboard {
	min-height: 100vh;
	padding-block: 2rem;
	background: #000;

	.wallpaper {
		position: fixed;
		inset: 0;
		background-position: center;
		background-size: cover;
		pointer-events: none;

		&:focus-visible { outline: 2px solid #b9e9ff; outline-offset: -6px; }
	}

	.dashboard-layout {
		position: relative;
		display: grid;
		grid-template-columns: minmax(222px, 1fr) minmax(0, 3.1fr);
		width: min(calc(100% - 3rem), 1344px);
		margin-inline: auto;
		gap: 1rem;
	}

	.plain-button {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2rem;
		padding: 0;
		background: transparent;
		border: 0;
		border-radius: 0.4rem;
		color: white;
		cursor: pointer;

		&:hover { background-color: #ffffff24; }
		&:focus-visible { outline: 2px solid white; outline-offset: 2px; }
	}

	.blur-background { inset: 0; pointer-events: none; }
	.add-card {
		order: 1;
		border: 0;
		background: transparent;
		font: inherit;
		cursor: pointer;
	}
	.widget-title {
		font-size: 1.25rem;
		line-height: 1.3;
	}

	.system-widget {
		> .widget-content { padding-bottom: 0.625rem; }
		.column { padding-bottom: 0.25rem; }
	}

	.storage-widget > .widget-content { padding-bottom: 1.5rem; }

	.drive { margin-top: 0.75rem; }
	.drive + .drive { margin-top: 1.5rem; }
	.drive-details {
		display: flex;
		gap: 0.8rem;
		align-items: center;
		color: #d8eaf4;
		font-size: 0.875rem;
		line-height: 1.45;
	}
	.drive-name { color: #f4fbff; font-weight: 600; }
	.drive-reading { color: rgb(216 234 244 / 82%); }
	.drive-details img { flex: 0 0 58px; }
	.drive-progress {
		display: block;
		appearance: none;
		width: 100%;
		height: 0.4rem;
		margin-top: 0.65rem;
		overflow: hidden;
		border: 0;
		border-radius: 999px;
		background: rgb(190 222 239 / 30%);

		&::-webkit-progress-bar { background: transparent; }
		&::-webkit-progress-value { background: #2478ef; border-radius: inherit; }
		&::-moz-progress-bar { background: #2478ef; border-radius: inherit; }
	}

	.app-heading {
		margin-bottom: 1rem;
		padding-inline: 0.5rem;
		color: white;
		font-size: 1.25rem;
		line-height: 1.3;
	}

	.app-grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 1rem;
	}

	.web-card { transition: box-shadow 0.3s; }
	.can-reorder .web-card .app-link { cursor: grab; }

	.web-card.card-drop-position {
		outline: 2px dashed #b9e9ff;
		outline-offset: -3px;
		background: rgb(4 67 106 / 55%);
	}
	.card-drop-position > * { visibility: hidden; }

	.add-symbol {
		font-size: clamp(2.75rem, 5vw, 3.75rem);
		font-weight: 300;
		line-height: 1;
	}

	.card-action {
		position: absolute;
		top: 0.4rem;
		right: 0.4rem;
		width: 1.75rem;
		height: 1.75rem;
		opacity: 0;
		background: #18181855;
	}
	.app-card:hover .card-action, .app-card:focus-within .card-action { opacity: 1; }

	.network-rates { gap: 0.75rem; }
	.network-chart {
		display: block;
		width: 100%;
		height: 5.5rem;
		margin-top: 0.75rem;
		background: repeating-linear-gradient(0deg, #ffffff19 0 1px, transparent 1px 22px);
	}
	.network-chart polyline { fill: none; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
	.download-line { stroke: #8acbff; }
	.upload-line { stroke: #7ff2be; }
}

.web-card-surface {
	position: absolute;
	inset: 0;
	border-radius: inherit;

	> .blur-background { inset: 0; }
}

:is(.dashboard, .card-drag-preview) {
	.app-link {
		position: absolute;
		inset: 0;
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		padding: 0.75rem;
		border: 0;
		background: transparent;
		color: white;
		font: inherit;
		font-size: 0.875rem;
		text-align: center;
		cursor: pointer;

		img, .tile-icon {
			width: clamp(42px, 5vw, 64px);
			height: clamp(42px, 5vw, 64px);
			object-fit: contain;
			border-radius: 0.75rem;
		}
		img.created-icon {
			width: clamp(42px, 5vw, 60px);
			height: clamp(42px, 5vw, 60px);
			border-radius: 0;
			filter: drop-shadow(0 2px 3px #071f3870);
		}
		span { max-width: 100%; }
		&:focus-visible { outline: 2px solid white; border-radius: inherit; }
	}

	.tile-icon {
		display: grid;
		place-items: center;
		background: #10969b;
		box-shadow: 0 1px 3px #0005;
	}
}

.app-card.card-drag-preview {
	opacity: 1 !important;
	transition: none;

	> .card-action { display: none; }

	.web-card-surface {
		transform: scale(0.82);
		transform-origin: var(--grab-x, 50%) var(--grab-y, 50%);
		background: #084c68;
		box-shadow: 0 5px 18px #0007;

		> .blur-background { backdrop-filter: none; }
	}
}

.wallpaper-picker { width: min(42rem, calc(100vw - 2rem)); }
.wallpaper-grid {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 0.75rem;
}
.wallpaper-choice {
	overflow: hidden;
	display: grid;
	gap: 0.25rem;
	padding: 0.25rem;
	border: 2px solid transparent;
	border-radius: 0.55rem;
	background: #f1f5f9;
	color: #183343;
	font: inherit;
	cursor: pointer;

	&:focus-visible, &[aria-pressed="true"] { border-color: #2478ef; }
	&:focus-visible { outline: 2px solid #2478ef; outline-offset: 2px; }
	img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 0.3rem; }
	span { padding: 0.15rem 0.25rem; }
}

.modal-actions { display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
.right-actions { margin-left: auto; display: flex; gap: 0.5rem; }

@media (max-width: 1050px) {
	.dashboard .app-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 820px) {
	.dashboard .app-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
	.dashboard { padding-top: 1.25rem; }
	.dashboard .dashboard-layout { grid-template-columns: minmax(0, 1fr); width: calc(100% - 2rem); }
	.dashboard .main-column { grid-row: 1; }
}
@media (max-width: 480px) {
	.wallpaper-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 360px) {
	.dashboard .app-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (hover: none) {
	.dashboard .app-card .card-action { opacity: 1; }
}
</style>
