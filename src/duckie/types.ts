export type State = 'idle' | 'listening' | 'thinking' | 'speaking' | 'performing' | 'sleeping' | 'waking'
  | 'pecking' | 'flying' | 'preening' | 'sneezing';
export type FlipOutcome = 'failure' | 'success';
export const FLIP_DURATION = 5.2;
export const NAP_DURATION = 5.8;
export const WAKE_SPEED = 2;
export const WAKE_DURATION = 3;
export const SPEECH_DURATION = 4.8;
export const SUCCESS_CHANCE = .1;
export const PECK_DURATION = 6.4;
export const FLIGHT_DURATION = 5.4;
export const PREEN_DURATION = 5.6;
export const SNEEZE_DURATION = 4.8;

export type Pose = {
  height: number; pitch: number; roll: number; headTilt: number; headYaw: number;
  headPitch: number; wing: number; beak: number; eyes: number; squash: number; feet: number;
  bodyOffset: number; footForward: number; deadpan: number; x: number; z: number; yaw: number;
  scaleX: number; scaleY: number; scaleZ: number; paddle: number; squeeze: number;
  hidden: number; sleepZ: number; boxWobble: number; boxBulge: number;
  leftFootLift: number; rightFootLift: number; leftFootStride: number; rightFootStride: number;
  leftFootSide: number; rightFootSide: number; leftFootYaw: number; rightFootYaw: number;
  bodySway: number; bodyLean: number; bodyPitch: number; rightWing: number;
};

export const neutralPose: Pose = {
  height: 0, pitch: 0, roll: 0, headTilt: 0, headYaw: 0, headPitch: 0,
  wing: 0, beak: 0, eyes: 1, squash: 1, feet: 0, bodyOffset: 0, footForward: 0, deadpan: 0,
  x: 0, z: 0, yaw: 0, scaleX: 1, scaleY: 1, scaleZ: 1, paddle: 0, squeeze: 0,
  hidden: 0, sleepZ: 0, boxWobble: 0, boxBulge: 0,
  leftFootLift: 0, rightFootLift: 0, leftFootStride: 0, rightFootStride: 0,
  leftFootSide: 0, rightFootSide: 0, leftFootYaw: 0, rightFootYaw: 0, bodySway: 0, bodyLean: 0,
  bodyPitch: 0, rightWing: 0,
};

export type Moment = { state: State; elapsed: number; outcome: FlipOutcome; wakeFrom: number };
