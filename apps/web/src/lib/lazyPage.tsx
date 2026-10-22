import { lazy, Suspense, type ComponentType, type ReactNode } from "react";

export type LazyPage<P extends object> = ComponentType<P> & { preload: () => Promise<void> };

/**
 * 페이지 단위 코드 분할. 처음 열 때만 불러오며 기다리는 동안 fallback(LOADING_01)이 뜬다.
 * 라우터가 이동을 startTransition 으로 감싸서, 이미 보이는 Suspense 는 fallback 대신 이전 화면을 붙잡아 둔다.
 * 그래서 페이지마다 자기 Suspense 를 새로 마운트해 이동 중에도 fallback 이 뜨게 한다.
 * 한 번 불러온 뒤에는 바로 그린다 (다시 Suspense 를 거치지 않는다). 테스트는 preload 로 미리 불러 둔다.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>, fallback: ReactNode): LazyPage<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const get = () => {
    pending ??= load().then((c) => (loaded = c));
    return pending;
  };
  // 제네릭 P 는 lazy() 의 ref 섞인 props 타입과 맞지 않아 여기서만 넓힌다 (밖으로는 LazyPage<P>)
  const Lazy = lazy(async () => ({ default: (await get()) as ComponentType<object> }));
  const Page = ((props: P) => {
    const C = loaded;
    return C ? (
      <C {...props} />
    ) : (
      <Suspense fallback={fallback}>
        <Lazy {...props} />
      </Suspense>
    );
  }) as LazyPage<P>;
  Page.preload = () => get().then(() => {});
  return Page;
}
