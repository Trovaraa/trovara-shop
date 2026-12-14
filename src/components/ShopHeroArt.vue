<template>
  <div class="harvest" aria-hidden="true">
    <img class="plantain" src="/images/products/story-green.webp" alt="" fetchpriority="high" />
    <img class="coconut" src="/images/products/story-open-coconut.webp" alt="" />
    <img class="oil" src="/images/products/story-palm-bowl.webp" alt="" />
    <img class="egg" src="/images/products/story-egg.webp" alt="" />
    <img class="egg second" src="/images/products/story-egg.webp" alt="" />
  </div>
</template>

<style scoped>
.harvest { position: relative; aspect-ratio: 1.55; isolation: isolate; }
.harvest::before {
  content: '';
  position: absolute;
  inset: 78% 1% -3%;
  background: radial-gradient(ellipse, #39210352, transparent 67%);
}
.harvest img { position: absolute; filter: drop-shadow(0 10px 6px #24150824); }
.plantain { width: 63%; bottom: 8%; left: 2%; transform: rotate(7deg); }
.coconut { width: 43%; right: 3%; bottom: 14%; transform: rotate(19deg); }
.oil { width: 32%; right: 23%; bottom: -1%; }
.egg { width: 13%; left: 26%; bottom: 0; transform: rotate(66deg); }
.egg.second { width: 12%; left: 37%; bottom: -3%; transform: rotate(-61deg); }
</style>
