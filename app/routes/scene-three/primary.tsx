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
import useGame from './stroe/useGame';
import GestureHud from './input/GestureHud';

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
        <GameCanvas>
          <OrbitControls target={[0,1,4]}/>
          <GradientSky />
          <BasicLights />
          <Physics>
            <BlockStart count={blocksCount} seed={blocksSeed}/>
            <Player></Player>
          </Physics>   
        </GameCanvas>
        <Interface></Interface>
        <GestureHud />
      </KeyboardControls>
      
    </div>
  </>;
}