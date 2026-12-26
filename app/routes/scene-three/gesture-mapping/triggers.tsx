import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { gestureMappingUi } from './store'

type TriggerButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
    children?: ReactNode
}

/** 可直接放到任意位置的手势映射设置按钮（复用现有按钮样式类即可） */
export function GestureMappingSettingsButton({
    children = '手势映射设置',
    ...buttonProps
}: TriggerButtonProps) {
    return (
        <button
            type="button"
            {...buttonProps}
            onClick={(event) => {
                event.currentTarget.blur()
                gestureMappingUi.openSettings()
            }}
        >
            {children}
        </button>
    )
}

/** 可直接放到任意位置的手势功能速览按钮 */
export function GestureGuideButton({
    children = '手势指南',
    ...buttonProps
}: TriggerButtonProps) {
    return (
        <button
            type="button"
            {...buttonProps}
            onClick={(event) => {
                event.currentTarget.blur()
                gestureMappingUi.openGuide()
            }}
        >
            {children}
        </button>
    )
}
