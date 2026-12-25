using System;
using System.Collections.Generic;
using UnityEngine;

namespace Streetline
{
    /// <summary>Physics constants shared by the skate simulation and the controller.</summary>
    public static class Phys
    {
        public const float Gravity = 24f;
        public const float PushAccel = 8.6f;
        public const float MaxPushSpeed = 13.2f;
        public const float MaxSpeed = 18.5f;
        public const float Brake = 17f;
        public const float RollFriction = 0.42f;
        public const float Drag = 0.022f;
        public const float Ollie = 6f;
        public const float OllieRunBonus = 1.5f;
        public const float StepHeight = 0.42f;
        public const float FlipRollRate = 10.5f;
        public const float FlipYawRate = 14f;
        public const float SpinRate = 6.2f;
        public const float SpinTolerance = 0.75f;
        public const float LandingRollTolerance = 0.55f;
        public const float LandingYawTolerance = 0.55f;
        public const float GrindCatchDist = 0.72f;
        public const float GrindMagnetDist = 1.15f;
        public const float ComboWindow = 2.6f;
        public const float RampPopWedge = 6.5f;
        public const float RampPopQuarter = 4f;
        public const float FixedStep = 1f / 120f;
    }

    [Serializable]
    public class FlipDef
    {
        public string id;
        public string displayName;
        public int points;
        public float roll;
        public float yaw;

        public static readonly Dictionary<string, FlipDef> All = new Dictionary<string, FlipDef>
        {
            { "kickflip", new FlipDef { id = "kickflip", displayName = "Kickflip", points = 100, roll = Mathf.PI * 2f, yaw = 0f } },
            { "heelflip", new FlipDef { id = "heelflip", displayName = "Heelflip", points = 100, roll = -Mathf.PI * 2f, yaw = 0f } },
            { "shove", new FlipDef { id = "shoveit", displayName = "Pop Shove-It", points = 80, roll = 0f, yaw = Mathf.PI } },
            { "shove360", new FlipDef { id = "shoveit360", displayName = "360 Shove-It", points = 150, roll = 0f, yaw = Mathf.PI * 2f } }
        };
    }

    [Serializable]
    public class RampDef
    {
        public int id;
        public string name;
        public string type = "wedge"; // wedge | quarter | flat
        public float x, z, w, l, h, yaw;

        public float Profile(float t)
        {
            if (type == "flat") return 1f;
            return type == "quarter" ? t * t : t;
        }
    }

    public struct GroundInfo
    {
        public float h;
        public RampDef ramp;
        public Vector3 normal;
    }

    [Serializable]
    public class RailDef
    {
        public int id;
        public string name;
        public string kind = "rail"; // rail | ledge
        public Vector3 a;
        public Vector3 b;
        public float width = 0.5f;
        public Vector2 dirXZ;
        public float lengthXZ;

        public RailDef() { }

        public RailDef(int id, string name, string kind, Vector3 a, Vector3 b, float width = 0.5f)
        {
            this.id = id; this.name = name; this.kind = kind; this.a = a; this.b = b; this.width = width;
            Vector2 flat = new Vector2(b.x - a.x, b.z - a.z);
            lengthXZ = flat.magnitude;
            dirXZ = lengthXZ > 0.0001f ? flat / lengthXZ : new Vector2(0f, -1f);
        }

        public float YAt(float t) => a.y + (b.y - a.y) * Mathf.Clamp01(t);
    }

    public class TrickEntry
    {
        public string id;
        public string displayName;
        public int basePoints;
        public int points;
        public float mult;
    }

    public struct BankedTrick
    {
        public int total;
        public TrickEntry[] entries;
        public int chain;
        public float bestCombo;
    }

    public class GrindState
    {
        public RailDef rail;
        public float t;
        public int dir;
        public float speed;
        public float time;
        public float balance;
        public float balanceSeed;
        public bool boardslide;
        public TrickEntry entry;
        public string displayName;
    }

    public class Controls
    {
        public float steer;
        public float throttle;
        public bool brake;
        public bool manual;
        public bool spinL;
        public bool spinR;
    }

    public struct LandInfo
    {
        public float airTime;
        public float impact;
        public float speed;
        public TrickEntry spinEntry;
        public float x, y, z;
    }

    public struct GrindStartInfo
    {
        public RailDef rail;
        public bool boardslide;
        public TrickEntry entry;
        public float speed;
    }

    public struct GrindEndInfo
    {
        public float duration;
        public RailDef rail;
        public bool boardslide;
        public bool bailed;
    }

    [Serializable]
    public struct HazardDef
    {
        public string axis; // "x" or "z"
        public float fixedCoord;
        public float baseCoord;
        public float amp;
        public float speed;
        public float phase;
    }

    [Serializable]
    public struct GateDef
    {
        public float x, y, z, ry;
    }

    [Serializable]
    public struct CoinDef
    {
        public float x, y, z;
    }

    /// <summary>Everything the pure skate simulation needs from the world.</summary>
    public interface IWorldQuery
    {
        GroundInfo GetGroundInfo(float x, float z);
        IReadOnlyList<RailDef> Rails { get; }
        Rect Bounds { get; }
    }

    public enum GameMode
    {
        ScoreAttack,
        TimeAttack,
        CoinRush,
        TrickMaster,
        HazardRun,
        FreeSkate
    }

    public class ModeConfig
    {
        public GameMode mode;
        public string title;
        public float time;
        public int gates;
        public int coins;
        public int targetScore;
        public string[] required;
        public int careerNumber;

        public static ModeConfig For(GameMode mode)
        {
            switch (mode)
            {
                case GameMode.ScoreAttack:
                    return new ModeConfig { mode = mode, title = "Score Attack", time = 90f, targetScore = 1800 };
                case GameMode.TimeAttack:
                    return new ModeConfig { mode = mode, title = "Time Attack", time = 55f, gates = 7 };
                case GameMode.CoinRush:
                    return new ModeConfig { mode = mode, title = "Coin Rush", time = 120f, coins = 12, targetScore = 12 };
                case GameMode.TrickMaster:
                    return new ModeConfig
                    {
                        mode = mode, title = "Trick Master", time = 0f,
                        required = new[] { "kickflip", "heelflip", "shoveit", "grind", "spin360" }
                    };
                case GameMode.HazardRun:
                    return new ModeConfig { mode = mode, title = "Hazard Run", time = 45f };
                default:
                    return new ModeConfig { mode = GameMode.FreeSkate, title = "Free Skate", time = 0f };
            }
        }
    }
}
