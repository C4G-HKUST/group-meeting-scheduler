<script setup>
import { computed } from 'vue'

const props = defineProps({
  title: { type: String, default: 'Group Meeting' },
  isPaused: { type: Boolean, default: false },
  isLive: { type: Boolean, default: false },
  isAuthenticated: { type: Boolean, default: false },
})
defineEmits(['login', 'logout', 'home'])

// The logo badge already says "C4G", so the wordmark drops that prefix.
// On narrow screens the trailing words are hidden to keep the header on one line.
const brandParts = computed(() => {
  const text = props.title.trim().replace(/^C4G\s+/i, '')
  const parts = text.split(/\s+/)
  return { head: parts[0] || props.title, tail: parts.slice(1).join(' ') }
})
</script>

<template>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#status" @click.prevent="$emit('home')">
        <span class="brand-mark" aria-hidden="true">C4G</span>
        <span>{{ brandParts.head }}<span v-if="brandParts.tail" class="brand-long">{{ ' ' + brandParts.tail }}</span></span>
      </a>

      <div class="header-auth">
        <span class="mode-chip" :title="isLive ? 'Changes are written to the repository' : 'Sign in to edit'">
          <span :class="isLive ? 'live-dot' : 'preview-dot'" aria-hidden="true"></span>
          <span class="label">{{ isLive ? 'Live mode' : 'Read only' }}</span>
          <span class="chip-sep" aria-hidden="true">·</span>
          <span>{{ isPaused ? 'Paused' : 'Running' }}</span>
        </span>
        <button v-if="!isAuthenticated" class="btn btn-outline btn-sm" @click="$emit('login')">Sign in</button>
        <button v-else class="btn btn-ghost btn-sm" @click="$emit('logout')">Sign out</button>
      </div>
    </div>
  </header>
</template>
