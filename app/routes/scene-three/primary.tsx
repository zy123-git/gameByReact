import { useEffect } from "react";
import { OrbitControls } from "@react-three/drei";
import { Physics } from '@react-three/rapier';
import { KeyboardControls } from '@react-three/drei';

import styles from "./primary.module.css"
import GameCanvas from './canvas/GameCanvas'
import BlockStart from "./block/basic"
import BasicLights from "./lights/basicLights"
import GradientSky from "./lights/GradientSky"
import Player from './player/basicPlayer';
import Interface from './interface/basic';
import LevelSelect from './interface/LevelSelect';
import MaterialPanel from './interface/MaterialPanel';
import MaterialBinder from './materials/MaterialBinder';
import useGame from './stroe/useGame';
import GestureHud from './input/GestureHud';
import GestureGuide from './gesture-mapping/GestureGuide';
import GestureMappingSettings from './gesture-mapping/GestureMappingSettings';
import { useGestureMappingStore } from './gesture-mapping/store';

const KEYBOARD_MAP = [
  {name:"forward",keys:['ArrowUp','KeyW']},
  {name:"backward",keys:['ArrowDown','KeyS']},
  {name:"leftward",keys:['ArrowLeft','KeyA']},
  {name:"rightward",keys:['ArrowRight','KeyD']},
  {name:"jump",keys:['Space']}
]

export default function home() {
  const blocksCount = useGame((state)=>state.blocksCount)
  const blocksSeed = useGame((state)=>state.blocksSeed)
  const phase = useGame((state)=>state.phase)
  const hydrateGestureMapping = useGestureMappingStore((state)=>state.hydrate)

  // 初始化读取本机保存的手势映射（幂等；SSR 阶段不访问 localStorage）
  useEffect(()=>{
    hydrateGestureMapping()
  },[hydrateGestureMapping])

  // 空格只负责跳跃：阻止聚焦在“重新开始”等按钮上时，浏览器按空格触发按钮点击
  useEffect(()=>{
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return
      event.preventDefault()
    }
    window.addEventListener("keydown", onKeyDown)
    return ()=>window.removeEventListener("keydown", onKeyDown)
  },[])

  return (
    <div className={styles.primary}>
      { phase === 'menu'
        // 独立选关界面：选关阶段完全不挂载 3D 场景、物理世界和游戏内 HUD
        ? <LevelSelect />
        : <KeyboardControls map={KEYBOARD_MAP}>
            <GameCanvas>
              <MaterialBinder />
              <OrbitControls target={[0,1,4]}/>
              <GradientSky />
              <BasicLights />
              <Physics>
                <BlockStart count={blocksCount} seed={blocksSeed}/>
                <Player></Player>
              </Physics>
            </GameCanvas>
            <Interface></Interface>
            <MaterialPanel />
          </KeyboardControls>
      }
      {/* 手势面板与设置层固定在顶层同一位置：进出游戏/选关切换时不会卸载重连摄像头/识别服务；
          选关页面只通过顶部按钮打开手势指南/映射设置，不显示右下角手势控制面板与浮动入口 */}
      <GestureHud visible={phase !== 'menu'} />
      <GestureGuide />
      <GestureMappingSettings />
    </div>
  );
}