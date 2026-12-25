# Integrating an external character (FBX/GLB) into STREETLINE 3D

This project builds the skater at runtime. The procedural rider is the default.
To use a model exported from another tool, follow these steps.

## 1. Prepare the model in your 3D tool

- Rig as a **Humanoid** (root, pelvis, spine, chest, neck, head, arms, legs, hands, feet).
- Pose in **A-pose** (arms slightly out, legs slightly apart).
- Include materials and textures (PBR).
- Export as **FBX** (preferred) or **GLB**.
- Target height around **1.7 to 1.8 meters**.

## 2. Import into Unity

1. Copy the FBX/GLB into `Assets/Resources/` and name it `STREETLINE_Character` (or `Character`).
   - Using `Assets/Resources/` lets the game load it at runtime.
2. Select the imported asset in the Project window.
3. In the Inspector, set **Rig** -> **Animation Type** to **Humanoid**.
4. Click **Apply**. Fix any bone mapping warnings.
5. If the model has animations, create an **Animator Controller** (Assets -> Create -> Animator Controller) with Humanoid clips for Idle and Skating, and assign it.

## 3. Optional: assign via inspector

If you instead create the Skater GameObject manually in a scene:

1. Add a `SkaterRig` component.
2. Set **Imported Character Prefab** to your model.
3. Set **Animator Controller** to your controller.
4. Adjust **Imported Scale** and **Imported Offset** if needed.

## 4. Materials and colors

- The game updates hoodie/shirt color and deck color at runtime via `SkaterRig.ApplyLook`.
- Make sure your model has a renderer whose GameObject name contains one of: `hoodie`, `shirt`, `torso`, `jacket`. The first match gets the hoodie color.
- The skateboard deck stays procedural and uses the deck color.

## 5. Animator parameters

If you use an Animator Controller, expose these parameters (float/bool) so the game can drive them:

- `Speed` (float): board speed.
- `Grounded` (bool): on ground.
- `Grinding` (bool): on a rail.
- `Manual` (bool): manual balance.
- `Bail` (bool): bailing.

## 6. Scale and orientation

- The game normalizes height to about 1.75 m if the model is far off.
- Forward direction should be +Z. If your model faces another way, rotate the root in the prefab.

## 7. Test

- Open an empty scene and run. The bootstrap spawns the game.
- The skater should use the imported model with the procedural board.
- Check the menu pose and in-run animations.

## Troubleshooting

- If the procedural rider still appears, the model was not found in `Resources`. Check the file name and folder.
- If materials look wrong, check renderer names and material slots.
- If the Animator does not move, assign an Animator Controller with Humanoid clips.