import { Canvas } from '@react-three/fiber'
import { OrbitControls } from "@react-three/drei";
import { Physics } from '@react-three/rapier';
import { KeyboardControls } from '@react-three/drei';

import styles from "./primary.module.css"
import BlockStart from "./block/basic"
import BasicLights from "./lights/basicLights"
import Player from './player/basicPlayer';
import Effects from './effects/basic';
import Interface from './interface/basic';
import useGame from './stroe/useGame';

export default function home() {
  const blocksCount = useGame((state)=>state.blocksCount)
  const blocksSeed = useGame((state)=>state.blocksSeed)

  return <>
    <div className={styles.primary}>
      <KeyboardControls
        map={[
          {name:"forward",keys:['ArrowUp','KeyW']},
          {name:"backward",keys:['ArrowDown','KeyS']},
          {name:"leftward",keys:['ArrowLeft','KeyA']},
          {name:"rightward",keys:['ArrowRight','KeyD']},
          {name:"jump",keys:['Space']}
        ]}
      >
        <Canvas
          shadows
          camera={{
            position: [0,3,-5],
            fov: 50,               // 视野角度
            near: 0.1,             // 近裁剪面
            far: 100,             // 远裁剪面
            zoom: 1,
          }}  
        >
          <OrbitControls target={[0,1,4]}/>
          <color attach="background" args={['#f5f3de']} />
          <BasicLights />
          <Physics>
            <BlockStart count={blocksCount} seed={blocksSeed}/>
            <Player></Player>
          </Physics>   

          <Effects></Effects>        
        </Canvas>
        <Interface></Interface>
      </KeyboardControls>
      
    </div>
  </>;
}