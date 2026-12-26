import { useEffect, useState } from "react"
import styles from "./materialPanel.module.css"
import {
    MATERIAL_PRESETS,
    MATERIAL_SLOTS,
    getMaterialPreset,
    type MaterialPreset,
    type MaterialSlotId,
} from "../materials/catalog"
import { useMaterialLibraryStore } from "../materials/store"

function PresetThumbnail({ preset }: { preset: MaterialPreset }) {
    return (
        <div className={styles.thumbnail}>
            {preset.kind === "solid" ? (
                <span className={styles.thumbnailSolid} style={{ background: preset.color }} />
            ) : (
                <img src={preset.baseColorUrl} alt={preset.name} loading="lazy" />
            )}
        </div>
    )
}

export default function MaterialPanel() {
    const [open, setOpen] = useState(false)
    const [expandedSlot, setExpandedSlot] = useState<MaterialSlotId | null>(null)

    const assignments = useMaterialLibraryStore((state) => state.assignments)
    const hydrate = useMaterialLibraryStore((state) => state.hydrate)
    const assign = useMaterialLibraryStore((state) => state.assign)
    const reset = useMaterialLibraryStore((state) => state.reset)

    useEffect(() => {
        hydrate()
    }, [hydrate])

    // Esc 收起当前展开的槽位
    useEffect(() => {
        if (!expandedSlot) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setExpandedSlot(null)
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [expandedSlot])

    const closePanel = () => {
        setOpen(false)
        setExpandedSlot(null)
    }

    return (
        <div className={styles.overlay}>
            {!open && (
                <button type="button" className={styles.toggle} onClick={() => setOpen(true)}>
                    材质库
                </button>
            )}

            {open && (
                <aside className={styles.panel} aria-label="材质库">
                    <header className={styles.header}>
                        <div>
                            <h2 className={styles.title}>材质库</h2>
                            <p className={styles.subtitle}>点击材质即可实时应用到对应物体</p>
                        </div>
                        <button
                            type="button"
                            className={styles.close}
                            onClick={closePanel}
                            aria-label="关闭材质库"
                        >
                            ×
                        </button>
                    </header>

                    <div className={styles.slots}>
                        {MATERIAL_SLOTS.map(({ id: slot, name }) => {
                            const current = getMaterialPreset(assignments[slot])
                            const expanded = expandedSlot === slot

                            return (
                                <section key={slot} className={styles.slot}>
                                    <button
                                        type="button"
                                        className={`${styles.slotRow} ${expanded ? styles.slotRowOpen : ""}`}
                                        onClick={() => setExpandedSlot(expanded ? null : slot)}
                                        aria-expanded={expanded}
                                    >
                                        <span className={styles.rowThumbnail}>
                                            <PresetThumbnail preset={current} />
                                        </span>
                                        <span className={styles.rowInfo}>
                                            <span className={styles.slotName}>{name}</span>
                                            <span className={styles.currentName}>{current.name}</span>
                                        </span>
                                        <span
                                            className={`${styles.chevron} ${expanded ? styles.chevronOpen : ""}`}
                                            aria-hidden="true"
                                        >
                                            ▾
                                        </span>
                                    </button>

                                    {expanded && (
                                        <div
                                            className={styles.gallery}
                                            role="group"
                                            aria-label={`${name}的可选材质`}
                                        >
                                            {MATERIAL_PRESETS.map((preset) => {
                                                const selected = preset.id === assignments[slot]
                                                return (
                                                    <button
                                                        key={preset.id}
                                                        type="button"
                                                        className={`${styles.preset} ${selected ? styles.presetSelected : ""}`}
                                                        onClick={() => assign(slot, preset.id)}
                                                        aria-pressed={selected}
                                                        title={preset.name}
                                                    >
                                                        <span className={styles.cardThumbnail}>
                                                            <PresetThumbnail preset={preset} />
                                                        </span>
                                                        <span className={styles.presetName}>{preset.name}</span>
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                </section>
                            )
                        })}
                    </div>

                    <footer className={styles.footer}>
                        <button type="button" className={styles.reset} onClick={reset}>
                            恢复默认
                        </button>
                    </footer>
                </aside>
            )}
        </div>
    )
}
