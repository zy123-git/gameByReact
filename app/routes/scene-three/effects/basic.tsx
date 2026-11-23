import { DepthOfField, EffectComposer } from "@react-three/postprocessing"

export default function Effect(){
    return <>
        <EffectComposer>
            <DepthOfField
                focusDistance={2.5}
                focusRange={1.5}
                bokehScale={2}
            ></DepthOfField>
        </EffectComposer>
    </>
}