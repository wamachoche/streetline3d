using System;
using System.Collections.Generic;
using UnityEngine;

namespace Streetline
{
    /// <summary>
    /// Pure C# port of the tested browser skate simulation.
    /// No scene or Unity object dependencies: drive it from a controller with a
    /// fixed 120 Hz step. The root sits at the wheel contact point.
    /// </summary>
    public class SkatePhysics
    {
        private const float Tau = Mathf.PI * 2f;
        private static readonly string[] FlipActions = { "kickflip", "heelflip", "shove", "shove360" };

        private readonly IWorldQuery world;
        private readonly Controls controls = new Controls();
        private readonly Dictionary<string, float> buffer = new Dictionary<string, float>();
        private readonly Dictionary<int, float> railCooldown = new Dictionary<int, float>();

        private GroundInfo groundInfo;
        private bool hasGroundInfo;
        private RampDef ramp;
        private float safeTimer;

        public event Action<float> OnOllie;
        public event Action OnLaunch;
        public event Action<TrickEntry> OnTrick;
        public event Action<BankedTrick> OnBank;
        public event Action<string> OnBail;
        public event Action<LandInfo> OnLand;
        public event Action<GrindStartInfo> OnGrindStart;
        public event Action<GrindEndInfo> OnGrindEnd;
        public event Action OnRespawn;

        // Position and motion.
        public float x, y, z;
        public float yaw;
        public float speed, vx, vy, vz;
        public bool grounded;
        public float airTime, airYaw;
        public float boardRoll, boardYaw, targetRoll, targetYaw;
        public float slideAngle, pushPhase;
        public bool pushing;
        public float elapsed;

        // Scoring and state.
        public readonly List<TrickEntry> entries = new List<TrickEntry>();
        public int chain;
        public float comboWindow;
        public float bestCombo = 1f;
        public bool justLanded;

        // Manual and grind.
        public bool manual;
        public float manualTime, manualBalance;
        public bool noseManual;
        public GrindState grind;

        // Bail.
        public float bailTime = -1f;
        public string bailReason = "";

        private float lastSafeX, lastSafeZ, lastSafeYaw;

        public SkatePhysics(IWorldQuery world)
        {
            this.world = world;
            Reset(0f, 31.5f, 0f);
        }

        public Controls Controls => controls;
        public RampDef CurrentRamp => ramp;
        public GroundInfo CurrentGround => groundInfo;
        public int PendingPoints
        {
            get
            {
                int sum = 0;
                for (int i = 0; i < entries.Count; i++) sum += entries[i].points;
                return sum;
            }
        }
        public float NextMultiplier => 1f + 0.5f * (chain + entries.Count);

        public string Status
        {
            get
            {
                if (bailTime >= 0f) return "BAILED";
                if (grind != null) return grind.boardslide ? "BOARDSLIDE" : "GRINDING";
                if (!grounded) return airTime > 0.28f ? "AIRBORNE" : "POPPING";
                if (manual) return noseManual ? "NOSE MANUAL" : "MANUAL";
                if (controls.brake && Mathf.Abs(speed) > 4f) return "POWERSLIDE";
                if (pushing) return "PUSHING";
                return Mathf.Abs(speed) > 0.4f ? "ROLLING" : "READY";
            }
        }

        private static float MoveToward(float v, float target, float maxDelta)
        {
            if (Mathf.Abs(target - v) <= maxDelta) return target;
            return v + Mathf.Sign(target - v) * maxDelta;
        }

        private static float AlignError(float angle, float period)
        {
            float m = ((angle % period) + period) % period;
            return Mathf.Min(m, period - m);
        }

        // ------------------------------------------------------------ lifecycle
        public void Reset(float startX, float startZ, float startYaw = 0f)
        {
            x = startX; z = startZ; yaw = startYaw;
            groundInfo = world.GetGroundInfo(x, z);
            y = groundInfo.h; hasGroundInfo = true;
            grounded = true; ramp = groundInfo.ramp;
            speed = vx = vy = vz = 0f;
            airTime = airYaw = 0f;
            boardRoll = boardYaw = targetRoll = targetYaw = 0f;
            entries.Clear(); chain = 0; comboWindow = 0f; bestCombo = 1f;
            manual = false; manualTime = 0f; manualBalance = 0f; noseManual = false;
            grind = null;
            bailTime = -1f; bailReason = "";
            slideAngle = pushPhase = 0f; pushing = false;
            buffer.Clear(); railCooldown.Clear();
            lastSafeX = startX; lastSafeZ = startZ; lastSafeYaw = startYaw;
            safeTimer = 0f; justLanded = false;
            controls.steer = controls.throttle = 0f;
            controls.brake = controls.manual = controls.spinL = controls.spinR = false;
        }

        public void SetControls(float steer, float throttle, bool brake, bool manualHeld, bool spinL, bool spinR)
        {
            controls.steer = Mathf.Clamp(steer, -1f, 1f);
            controls.throttle = Mathf.Clamp(throttle, -1f, 1f);
            controls.brake = brake;
            controls.manual = manualHeld;
            controls.spinL = spinL;
            controls.spinR = spinR;
        }

        public void Queue(string action)
        {
            if (!string.IsNullOrEmpty(action)) buffer[action] = 0.16f;
        }

        // ------------------------------------------------------------ scoring
        private TrickEntry RegisterEntry(string id, string displayName, int basePoints)
        {
            float mult = NextMultiplier;
            var entry = new TrickEntry
            {
                id = id, displayName = displayName, basePoints = basePoints,
                points = Mathf.RoundToInt(basePoints * mult), mult = mult
            };
            entries.Add(entry);
            OnTrick?.Invoke(entry);
            return entry;
        }

        private void Bank()
        {
            if (entries.Count == 0) return;
            var banked = entries.ToArray();
            int total = 0;
            for (int i = 0; i < banked.Length; i++) total += banked[i].points;
            chain += banked.Length;
            entries.Clear();
            comboWindow = Phys.ComboWindow;
            bestCombo = Mathf.Max(bestCombo, 1f + 0.5f * Mathf.Max(0, chain - 1));
            OnBank?.Invoke(new BankedTrick { total = total, entries = banked, chain = chain, bestCombo = bestCombo });
        }

        private void Bail(string reason)
        {
            if (bailTime >= 0f) return;
            bailTime = 0f;
            bailReason = reason;
            entries.Clear(); chain = 0; comboWindow = 0f;
            manual = false; manualTime = 0f;
            grind = null;
            grounded = false; ramp = null; hasGroundInfo = false;
            speed *= 0.3f; vy = 0f; pushing = false; airTime = 0f; airYaw = 0f;
            OnBail?.Invoke(reason);
        }

        public void ForceBail(string reason) => Bail(reason);

        private void Respawn()
        {
            x = lastSafeX; z = lastSafeZ; yaw = lastSafeYaw;
            groundInfo = world.GetGroundInfo(x, z);
            y = groundInfo.h; hasGroundInfo = true; ramp = groundInfo.ramp;
            grounded = true;
            speed = vx = vy = vz = 0f;
            airTime = airYaw = 0f;
            boardRoll = boardYaw = targetRoll = targetYaw = 0f;
            manual = false; grind = null; slideAngle = 0f;
            bailTime = -1f; bailReason = "";
            entries.Clear(); chain = 0; comboWindow = 0f;
            buffer.Clear();
            OnRespawn?.Invoke();
        }

        // ------------------------------------------------------------ main step
        public void Step(float dt)
        {
            elapsed += dt;
            justLanded = false;

            if (bailTime >= 0f)
            {
                bailTime += dt;
                boardRoll += dt * 7.5f;
                boardYaw += dt * 3.2f;
                speed = MoveToward(speed, 0f, 6f * dt);
                if (bailTime >= 1.05f) Respawn();
                DecayBuffers(dt);
                return;
            }

            if (railCooldown.Count > 0)
            {
                var keys = new List<int>(railCooldown.Keys);
                for (int i = 0; i < keys.Count; i++)
                {
                    float t = railCooldown[keys[i]] - dt;
                    if (t <= 0f) railCooldown.Remove(keys[i]);
                    else railCooldown[keys[i]] = t;
                }
            }

            if (grind != null)
            {
                StepGrind(dt);
                TweenBoard(dt);
                DecayBuffers(dt);
                DecayCombo(dt);
                return;
            }

            if (grounded && HasBuffer("ollie")) DoOllie();

            if (grounded)
            {
                if (controls.manual && !manual && Mathf.Abs(speed) > 2f)
                {
                    manual = true; manualTime = 0f; manualBalance = 0f;
                    noseManual = controls.throttle > 0.35f;
                    pushing = false;
                }
                else if (manual && !controls.manual)
                {
                    EndManual();
                }
            }

            if (grounded) StepGround(dt);
            else StepAir(dt);

            if (grounded && manual) StepManual(dt);

            TweenBoard(dt);
            DecayBuffers(dt);
            DecayCombo(dt);
        }

        private bool HasBuffer(string key) => buffer.TryGetValue(key, out float t) && t > 0f;
        private void ClearBuffer(string key) { buffer.Remove(key); }

        private void DecayBuffers(float dt)
        {
            if (buffer.Count == 0) return;
            var keys = new List<string>(buffer.Keys);
            for (int i = 0; i < keys.Count; i++)
            {
                float v = buffer[keys[i]] - dt;
                if (v <= 0f) buffer.Remove(keys[i]);
                else buffer[keys[i]] = v;
            }
        }

        private void DecayCombo(float dt)
        {
            if (chain > 0 && entries.Count == 0 && grounded && !manual && grind == null)
            {
                comboWindow -= dt;
                if (comboWindow <= 0f) { chain = 0; comboWindow = 0f; }
            }
        }

        private void TweenBoard(float dt)
        {
            float kr = 1f - Mathf.Exp(-Phys.FlipRollRate * dt);
            float ky = 1f - Mathf.Exp(-Phys.FlipYawRate * dt);
            boardRoll += (targetRoll - boardRoll) * kr;
            boardYaw += (targetYaw - boardYaw) * ky;
        }

        // ------------------------------------------------------------ ground
        private void StepGround(float dt)
        {
            GroundInfo gi = hasGroundInfo ? groundInfo : world.GetGroundInfo(x, z);

            if (manual)
            {
                pushing = false;
            }
            else if (controls.throttle > 0.08f)
            {
                if (speed < Phys.MaxPushSpeed)
                    speed += Phys.PushAccel * controls.throttle * dt * (speed < 0f ? 1.6f : 1f);
                pushing = true;
                pushPhase += dt * (1.45f + Mathf.Abs(speed) * 0.085f);
            }
            else if (controls.throttle < -0.08f)
            {
                pushing = false;
                if (speed > 0.7f) speed = MoveToward(speed, 0f, 12f * dt * Mathf.Abs(controls.throttle));
                else speed = MoveToward(speed, -3.6f, Phys.PushAccel * 0.55f * Mathf.Abs(controls.throttle) * dt);
            }
            else pushing = false;

            if (controls.brake)
            {
                speed = MoveToward(speed, 0f, Phys.Brake * dt);
                pushing = false;
            }

            if (gi.ramp != null)
            {
                Vector3 n = gi.normal;
                float gx = -n.x / n.y, gz = -n.z / n.y;
                float fx0 = -Mathf.Sin(yaw), fz0 = -Mathf.Cos(yaw);
                float grad2 = gx * gx + gz * gz;
                float aFwd = (-Phys.Gravity * (gx * fx0 + gz * fz0)) / (1f + grad2) * 1.15f;
                speed += aFwd * dt;
            }

            if (!pushing && !controls.brake)
            {
                float drag = Phys.RollFriction + Mathf.Abs(speed) * Phys.Drag * Mathf.Abs(speed);
                speed = MoveToward(speed, 0f, drag * dt);
            }
            speed = Mathf.Clamp(speed, -8f, Phys.MaxSpeed);

            float speedNorm = Mathf.Clamp(Mathf.Abs(speed) / Phys.MaxPushSpeed, 0f, 1f);
            float turnRate = Mathf.Lerp(2.35f, 1.45f, speedNorm);
            float pivot = Mathf.Abs(speed) < 0.25f ? (controls.throttle > 0.2f ? 0.85f : 0f) : 1f;
            float slideBoost = controls.brake ? 1.35f : 1f;
            float dirSign = speed < 0f ? -1f : 1f;
            yaw -= controls.steer * turnRate * slideBoost * pivot * Mathf.Clamp(0.35f + Mathf.Abs(speed) / 2.5f, 0f, 1f) * dirSign * dt;

            float slideTarget = controls.brake && Mathf.Abs(speed) > 4f ? -controls.steer * 0.55f : 0f;
            slideAngle += (slideTarget - slideAngle) * (1f - Mathf.Exp(-8f * dt));

            float fx = -Mathf.Sin(yaw), fz = -Mathf.Cos(yaw);
            float nx = x + fx * speed * dt;
            float nz = z + fz * speed * dt;

            Rect b = world.Bounds;
            if (nx < b.xMin) { nx = b.xMin; speed *= 0.72f; }
            if (nx > b.xMax) { nx = b.xMax; speed *= 0.72f; }
            if (nz < b.yMin) { nz = b.yMin; speed *= 0.72f; }
            if (nz > b.yMax) { nz = b.yMax; speed *= 0.72f; }

            GroundInfo ng = world.GetGroundInfo(nx, nz);
            if (ng.h > y + Phys.StepHeight)
            {
                GroundInfo gxInfo = world.GetGroundInfo(nx, z);
                GroundInfo gzInfo = world.GetGroundInfo(x, nz);
                if (gxInfo.h <= y + Phys.StepHeight) { nz = z; ng = gxInfo; speed *= 0.86f; }
                else if (gzInfo.h <= y + Phys.StepHeight) { nx = x; ng = gzInfo; speed *= 0.86f; }
                else { nx = x; nz = z; ng = gi; speed *= 0.15f; }
            }

            if (ng.h >= y - 0.3f)
            {
                float climb = (ng.h - y) / dt;
                x = nx; z = nz; y = ng.h;
                groundInfo = ng; hasGroundInfo = true; ramp = ng.ramp;
                vy = Mathf.Clamp(climb, -14f, 16f);
                grounded = true;
                vx = fx * speed; vz = fz * speed;

                if (ng.ramp == null)
                {
                    safeTimer += dt;
                    if (safeTimer > 0.8f && Mathf.Abs(speed) > 0.7f)
                    {
                        safeTimer = 0f;
                        lastSafeX = x; lastSafeZ = z; lastSafeYaw = yaw;
                    }
                }
            }
            else
            {
                x = nx; z = nz;
                grounded = false; ramp = null; hasGroundInfo = false;
                airTime = 0f; airYaw = 0f; pushing = false;
                vx = fx * speed; vz = fz * speed;

                // Leaving a ramp lip adds a pop for flips and 360 spins.
                if (gi.ramp != null && gi.ramp.type != "flat" && vy > 0.3f)
                {
                    float run = Mathf.Clamp(Mathf.Abs(speed) / Phys.MaxPushSpeed, 0.4f, 1.3f);
                    float basePop = gi.ramp.type == "quarter" ? Phys.RampPopQuarter : Phys.RampPopWedge;
                    vy += basePop * (0.75f + 0.25f * run);
                }
                OnLaunch?.Invoke();
            }
        }

        private void DoOllie()
        {
            float prevClimb = Mathf.Max(0f, vy);
            float run = Mathf.Clamp(Mathf.Max(0f, speed) / Phys.MaxPushSpeed, 0f, 1.1f);
            vy = Phys.Ollie + Phys.OllieRunBonus * run + prevClimb * 0.2f;
            float fx = -Mathf.Sin(yaw), fz = -Mathf.Cos(yaw);
            vx = fx * speed; vz = fz * speed;
            grounded = false; ramp = null; hasGroundInfo = false;
            airTime = 0f; airYaw = 0f; pushing = false; slideAngle = 0f;
            ClearBuffer("ollie");
            OnOllie?.Invoke(vy);
        }

        // ------------------------------------------------------------ manual
        private void StepManual(float dt)
        {
            manualTime += dt;
            float t = elapsed;
            float drift = Mathf.Sin(t * 1.7f + manualTime * 0.6f) * 0.3f + Mathf.Sin(t * 4.1f) * 0.18f;
            manualBalance += (drift - manualBalance * 0.5f + controls.steer * 1.85f) * dt;
            if (Mathf.Abs(manualBalance) > 1f)
            {
                manualBalance = Mathf.Clamp(manualBalance, -1f, 1f);
                Bail(noseManual ? "Lost the nose manual" : "Lost the manual");
                return;
            }
            if (Mathf.Abs(speed) < 1.2f) EndManual();
        }

        private void EndManual()
        {
            if (!manual) return;
            manual = false;
            if (manualTime > 0.22f)
            {
                int basePoints = 35 + Mathf.RoundToInt(manualTime * 65f);
                RegisterEntry(noseManual ? "nosemanual" : "manual", noseManual ? "Nose Manual" : "Manual", basePoints);
                Bank();
            }
            manualTime = 0f; manualBalance = 0f; noseManual = false;
        }

        // ------------------------------------------------------------ air
        private bool FlipIdle()
        {
            return Mathf.Abs(targetRoll - boardRoll) < 0.28f && Mathf.Abs(targetYaw - boardYaw) < 0.28f;
        }

        private void StepAir(float dt)
        {
            airTime += dt;

            for (int i = 0; i < FlipActions.Length; i++)
            {
                string key = FlipActions[i];
                if (!HasBuffer(key)) continue;
                if (!FlipIdle()) continue;
                FlipDef def = FlipDef.All[key];
                targetRoll += def.roll;
                targetYaw += def.yaw;
                RegisterEntry(def.id, def.displayName, def.points);
                ClearBuffer(key);
            }

            int spin = (controls.spinL ? 1 : 0) - (controls.spinR ? 1 : 0);
            if (spin != 0)
            {
                float dy = spin * Phys.SpinRate * dt;
                yaw += dy;
                airYaw += dy;
            }

            vy -= Phys.Gravity * dt;
            x += vx * dt;
            z += vz * dt;
            y += vy * dt;

            Rect b = world.Bounds;
            if (x < b.xMin) { x = b.xMin; vx = 0f; }
            if (x > b.xMax) { x = b.xMax; vx = 0f; }
            if (z < b.yMin) { z = b.yMin; vz = 0f; }
            if (z > b.yMax) { z = b.yMax; vz = 0f; }
            speed = Mathf.Sqrt(vx * vx + vz * vz);
            pushing = false;

            if (TryGrindCatch(false)) return;
            if (HasBuffer("grind") && TryGrindCatch(true)) return;

            GroundInfo gi = world.GetGroundInfo(x, z);
            if (y <= gi.h + 0.02f && vy <= 0.1f && airTime > 0.045f) Land(gi);
        }

        private void Land(GroundInfo gi)
        {
            float time = airTime;
            float impact = -vy;
            float rollErr = AlignError(boardRoll, Tau);
            float yawErr = AlignError(boardYaw, Mathf.PI);
            if (time > 0.12f && (rollErr > Phys.LandingRollTolerance || yawErr > Phys.LandingYawTolerance))
            {
                Bail(rollErr > yawErr ? "Landed mid-flip" : "Landed mid-shove-it");
                return;
            }

            TrickEntry spinEntry = null;
            float spin = airYaw;
            int steps = Mathf.RoundToInt(Mathf.Abs(spin) / Mathf.PI);
            float residual = Mathf.Abs(Mathf.Abs(spin) - steps * Mathf.PI);
            if (steps >= 1 && residual <= Phys.SpinTolerance)
            {
                int deg = steps * 180;
                string dir = spin > 0f ? "Frontside" : "Backside";
                int basePoints = 80 * steps + (steps > 1 ? 60 * (steps - 1) : 0);
                spinEntry = RegisterEntry("spin" + deg, dir + " " + deg, basePoints);
            }

            float fx = -Mathf.Sin(yaw), fz = -Mathf.Cos(yaw);
            speed = vx * fx + vz * fz;

            y = gi.h; grounded = true; ramp = gi.ramp; groundInfo = gi; hasGroundInfo = true;
            vy = 0f; airTime = 0f; airYaw = 0f;
            boardRoll = 0f; boardYaw = 0f; targetRoll = 0f; targetYaw = 0f;
            slideAngle = 0f; safeTimer = 0f;
            if (gi.ramp == null) { lastSafeX = x; lastSafeZ = z; lastSafeYaw = yaw; }
            justLanded = true;
            Bank();
            OnLand?.Invoke(new LandInfo { airTime = time, impact = impact, speed = speed, spinEntry = spinEntry, x = x, y = y, z = z });
        }

        // ------------------------------------------------------------ grind
        private bool TryGrindCatch(bool magnet)
        {
            float rollErr = AlignError(boardRoll, Tau);
            float yawErr = AlignError(boardYaw, Mathf.PI);
            if (rollErr > 0.4f || yawErr > 0.4f) return false;
            if (!magnet && (airTime < 0.07f || vy > 0.8f)) return false;
            if (magnet && airTime < 0.02f) return false;

            RailDef bestRail = null;
            float bestT = 0f, bestCx = 0f, bestCz = 0f, bestRailY = 0f, bestScore = float.MaxValue;
            var rails = world.Rails;
            for (int i = 0; i < rails.Count; i++)
            {
                RailDef rail = rails[i];
                if (railCooldown.TryGetValue(rail.id, out float cd) && cd > 0f) continue;
                float dx = x - rail.a.x, dz = z - rail.a.z;
                float t = (dx * rail.dirXZ.x + dz * rail.dirXZ.y) / rail.lengthXZ;
                if (t < 0.035f || t > 0.965f) continue;
                float cx = rail.a.x + rail.dirXZ.x * rail.lengthXZ * t;
                float cz = rail.a.z + rail.dirXZ.y * rail.lengthXZ * t;
                float horiz = Mathf.Sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz));
                float railY = rail.YAt(t);
                float targetY = railY - 0.1f;
                float dy = y - targetY;
                if (magnet)
                {
                    if (horiz > Phys.GrindMagnetDist || dy < -0.35f || dy > 0.95f) continue;
                }
                else
                {
                    if (horiz > Phys.GrindCatchDist || dy < -0.15f || dy > 0.65f) continue;
                }
                float score = horiz + Mathf.Abs(dy) * 0.5f;
                if (score < bestScore)
                {
                    bestScore = score; bestRail = rail; bestT = t; bestCx = cx; bestCz = cz; bestRailY = railY;
                }
            }
            if (bestRail == null) return false;
            LockGrind(bestRail, bestT, bestCx, bestCz, bestRailY, magnet);
            return true;
        }

        private void LockGrind(RailDef rail, float t, float cx, float cz, float railY, bool magnet)
        {
            float along = vx * rail.dirXZ.x + vz * rail.dirXZ.y;
            int dir = along >= 0f ? 1 : -1;
            float newSpeed = Mathf.Max(2.3f, Mathf.Sqrt(vx * vx + vz * vz) * (magnet ? 0.86f : 0.94f));
            bool boardslide = controls.spinL || controls.spinR;
            float fx = rail.dirXZ.x * dir, fz = rail.dirXZ.y * dir;
            yaw = Mathf.Atan2(-fx, -fz);
            x = cx; z = cz; y = railY - 0.1f;
            vx = fx * newSpeed; vz = fz * newSpeed; vy = 0f; speed = newSpeed;
            grounded = false; ramp = null; hasGroundInfo = false;
            airTime = 0f; airYaw = 0f; pushing = false; slideAngle = 0f;
            boardRoll = 0f; targetRoll = 0f;
            boardYaw = boardslide ? Mathf.PI / 2f : 0f;
            targetYaw = boardYaw;

            string name = boardslide ? "Boardslide" : rail.kind == "ledge" ? "5-0 Grind" : "50-50 Grind";
            TrickEntry entry = RegisterEntry(boardslide ? "boardslide" : "grind", name, 100);
            grind = new GrindState
            {
                rail = rail, t = t, dir = dir, speed = newSpeed, time = 0f,
                balance = 0.15f * Mathf.Sin(elapsed * 1.3f + rail.id),
                balanceSeed = rail.id * 1.9f + 0.7f, boardslide = boardslide, entry = entry, displayName = name
            };
            ClearBuffer("grind");
            OnGrindStart?.Invoke(new GrindStartInfo { rail = rail, boardslide = boardslide, entry = entry, speed = newSpeed });
        }

        private void StepGrind(float dt)
        {
            GrindState g = grind;
            RailDef rail = g.rail;
            g.time += dt;
            g.t += g.dir * g.speed * dt / rail.lengthXZ;
            g.speed = MoveToward(g.speed, 2.2f, 0.5f * dt);

            float t = elapsed;
            float noise = Mathf.Sin(t * 2.2f + g.balanceSeed) * 0.46f + Mathf.Sin(t * 5.1f + g.balanceSeed * 1.6f) * 0.2f;
            g.balance += (noise - g.balance * 0.56f + controls.steer * 1.8f) * dt;
            if (Mathf.Abs(g.balance) > 1f)
            {
                g.balance = Mathf.Clamp(g.balance, -1f, 1f);
                OnGrindEnd?.Invoke(new GrindEndInfo { duration = g.time, rail = rail, boardslide = g.boardslide, bailed = true });
                Bail("Lost balance on the grind");
                return;
            }

            if (g.t >= 1f || g.t <= 0f) { LeaveGrind(false); return; }
            if (HasBuffer("ollie")) { ClearBuffer("ollie"); LeaveGrind(true); return; }

            float tc = Mathf.Clamp01(g.t);
            float railY = rail.YAt(tc);
            x = rail.a.x + (rail.b.x - rail.a.x) * tc;
            z = rail.a.z + (rail.b.z - rail.a.z) * tc;
            y = railY - 0.1f;
            float fx = rail.dirXZ.x * g.dir, fz = rail.dirXZ.y * g.dir;
            vx = fx * g.speed; vz = fz * g.speed; speed = g.speed;

            int b = Mathf.RoundToInt((100f + g.time * 72f) * (g.boardslide ? 1.3f : rail.kind == "ledge" ? 1.12f : 1f));
            g.entry.basePoints = b;
            g.entry.points = Mathf.RoundToInt(b * g.entry.mult);
        }

        private void LeaveGrind(bool popped)
        {
            GrindState g = grind;
            float fx = g.rail.dirXZ.x * g.dir, fz = g.rail.dirXZ.y * g.dir;
            yaw = Mathf.Atan2(-fx, -fz);
            vx = fx * g.speed; vz = fz * g.speed; speed = g.speed;
            grounded = false; hasGroundInfo = false; ramp = null;
            airTime = 0f; airYaw = 0f;
            vy = popped ? Phys.Ollie * 0.92f + 0.06f * g.speed : 3.9f + 0.05f * g.speed;
            boardRoll = 0f; targetRoll = 0f; boardYaw = 0f; targetYaw = 0f;
            railCooldown[g.rail.id] = 0.5f;
            grind = null;
            OnGrindEnd?.Invoke(new GrindEndInfo { duration = g.time, rail = g.rail, boardslide = g.boardslide, bailed = false });
            Bank();
        }
    }
}
