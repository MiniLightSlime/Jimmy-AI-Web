const DEFAULT_BOTTOM_THRESHOLD = 12;

export function isAtBottom(container, threshold = DEFAULT_BOTTOM_THRESHOLD) {
  if (!container) return false;
  return container.scrollHeight - container.scrollTop - container.clientHeight <= threshold;
}

export function scrollToBottomIfNeeded(container, shouldFollow, behavior = "auto") {
  if (!container || !shouldFollow) return false;
  container.scrollTo({ top: container.scrollHeight, behavior });
  return true;
}

export function createConversationScrollController(container, threshold = DEFAULT_BOTTOM_THRESHOLD) {
  let shouldFollow = isAtBottom(container, threshold);
  let previousScrollTop = container?.scrollTop ?? 0;

  const handleScroll = () => {
    const currentScrollTop = container.scrollTop;
    if (isAtBottom(container, threshold)) {
      shouldFollow = true;
    } else if (currentScrollTop < previousScrollTop) {
      shouldFollow = false;
    }
    previousScrollTop = currentScrollTop;
  };

  container?.addEventListener("scroll", handleScroll, { passive: true });

  return {
    isFollowing: () => shouldFollow,
    scrollToBottom(behavior = "auto") {
      const didScroll = scrollToBottomIfNeeded(container, shouldFollow, behavior);
      if (didScroll) previousScrollTop = container.scrollTop;
      return didScroll;
    },
    destroy() {
      container?.removeEventListener("scroll", handleScroll);
    }
  };
}
