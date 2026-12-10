import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import { installArchiveReceiveApi } from './data/archive-receive-store'
import './styles/global.css'
import './styles/archive-batch.css'

installArchiveReceiveApi()

const app = createApp(App)
app.use(router)
app.mount('#app')
