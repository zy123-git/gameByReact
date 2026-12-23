// 参与动画编排的最小接口；特效、相机、角色等都可以实现它
export interface AnimationTarget {
    // 编排中引用目标时使用的名字
    name?: string
    // 暴露给编排的可驱动值
    uniforms?: Record<string, any>
}
