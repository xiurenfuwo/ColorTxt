<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { icons } from "../icons";
import { isPointerOnAppModalAbove, registerModal } from "../utils/modalStack";

const props = defineProps<{
  open: boolean;
  title: string;
  text: string;
  floatCenterX: number;
  floatRootTop: number;
  openDownward: boolean;
  maxHeight: number;
}>();

const emit = defineEmits<{
  close: [];
  jump: [];
}>();

const panelZIndex = ref(6000);
const popupPanelRef = ref<HTMLElement | null>(null);
const bodyRef = ref<HTMLElement | null>(null);
let modalUnregister: (() => void) | null = null;
let removeOutsideListener: (() => void) | null = null;

function bindOutsideClose() {
  removeOutsideListener?.();
  const onPointerDown = (ev: PointerEvent) => {
    const t = ev.target as Node | null;
    if (!t) return;
    if (popupPanelRef.value?.contains(t)) return;
    // 下拉 Teleport 到 body 的面板不关脚注浮层
    if (t instanceof Element && t.closest(".customSelectPanel")) return;
    // 仅忽略叠在脚注浮层之上的 AppModal；下层区域（如找书阅读器）不阻拦关闭
    if (isPointerOnAppModalAbove(t, panelZIndex.value)) return;
    emit("close");
  };
  window.addEventListener("pointerdown", onPointerDown, true);
  removeOutsideListener = () => {
    window.removeEventListener("pointerdown", onPointerDown, true);
    removeOutsideListener = null;
  };
}

watch(
  () => props.open,
  async (o) => {
    modalUnregister?.();
    modalUnregister = null;
    removeOutsideListener?.();
    if (!o) return;
    const reg = registerModal({
      close: () => emit("close"),
      getEscClosable: () => true,
      setZIndex: (z) => {
        panelZIndex.value = z;
      },
    });
    panelZIndex.value = reg.zIndex;
    modalUnregister = reg.unregister;
    await nextTick();
    bodyRef.value?.scrollTo({ top: 0 });
    bindOutsideClose();
  },
);

onBeforeUnmount(() => {
  modalUnregister?.();
  modalUnregister = null;
  removeOutsideListener?.();
});
</script>

<template>
  <div
    v-show="open"
    class="fnPopupRoot"
    :class="{ fnPopupRootDown: openDownward }"
    :style="{
      top: `${floatRootTop}px`,
      left: `${floatCenterX}px`,
      zIndex: panelZIndex,
    }"
  >
    <div
      ref="popupPanelRef"
      class="fnPopup"
      role="dialog"
      aria-label="注释"
      :style="{ maxHeight: `${maxHeight}px` }"
    >
      <header class="fnPopupHeader">
        <div class="fnPopupTitle">[{{ title }}]</div>
        <button
          type="button"
          class="fnPopupIconBtn"
          aria-label="跳转到注释内容"
          title="跳转到注释内容"
          @click="emit('jump')"
        >
          <span aria-hidden="true" v-html="icons.location"></span>
        </button>
        <button
          type="button"
          class="fnPopupIconBtn"
          aria-label="关闭"
          @click="emit('close')"
        >
          <span aria-hidden="true" v-html="icons.close"></span>
        </button>
      </header>
      <div ref="bodyRef" class="fnPopupBody">{{ text }}</div>
    </div>
  </div>
</template>

<style scoped>
.fnPopupRoot {
  position: fixed;
  transform: translate(-50%, -100%);
  pointer-events: none;
}
.fnPopupRootDown {
  transform: translate(-50%, 0);
}
.fnPopup {
  pointer-events: auto;
  width: min(420px, calc(100vw - 24px));
  max-height: 420px;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 8px 28px color-mix(in srgb, #000 18%, transparent);
  overflow: hidden;
}
.fnPopupHeader {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.fnPopupTitle {
  flex: 1 1 0;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.fnPopupIconBtn {
  flex-shrink: 0;
  display: inline-flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--fg);
  cursor: pointer;
  padding: 0;
}
.fnPopupIconBtn:hover {
  background: var(--icon-btn-bg-hover);
}
.fnPopupIconBtn :deep(svg) {
  width: 16px;
  height: 16px;
  display: block;
}
.fnPopupIconBtn :deep(svg path) {
  fill: currentColor;
}
.fnPopupBody {
  padding: 10px 12px 12px;
  overflow: auto;
  min-height: 0;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  text-align: left;
  user-select: text;
  -webkit-user-select: text;
  cursor: auto;
}
</style>
