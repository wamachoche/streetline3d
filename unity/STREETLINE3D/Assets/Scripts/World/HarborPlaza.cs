using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace Streetline
{
    public static class HarborPlaza
    {
        public static Rect BoundsRect = new Rect(-28.5f, -42f, 57f, 90.5f);
        public static readonly List<RampDef> Ramps = new List<RampDef>();
        public static readonly List<RailDef> Rails = new List<RailDef>();
        public static readonly List<HazardDef> Hazards = new List<HazardDef>();
        public static readonly List<GateDef> Gates = new List<GateDef>();
        public static readonly List<CoinDef> Coins = new List<CoinDef>();
        public static readonly Dictionary<string, string[]> Achievements = new Dictionary<string, string[]>();
        public static readonly Dictionary<string, string[]> Locker = new Dictionary<string, string[]>();
        public static readonly string[] TrickList = { "kickflip", "heelflip", "shoveit", "grind", "spin360" };

        private static bool built;

        public static void BuildData()
        {
            if (built) return;
            built = true;
            Ramps.Clear(); Rails.Clear(); Hazards.Clear(); Gates.Clear(); Coins.Clear();
            Achievements.Clear(); Locker.Clear();

            // Ramps.
            Ramps.Add(new RampDef { id = 1, name = "Launch Ramp", type = "wedge", x = -15f, z = -10f, w = 8f, l = 10f, h = 3.2f, yaw = 0f });
            Ramps.Add(new RampDef { id = 2, name = "Half-Pipe", type = "quarter", x = 18f, z = 5f, w = 18f, l = 6f, h = 4.2f, yaw = 90f });
            Ramps.Add(new RampDef { id = 3, name = "Hip Transfer", type = "wedge", x = 0f, z = 26f, w = 6f, l = 8f, h = 2.6f, yaw = 45f });
            Ramps.Add(new RampDef { id = 4, name = "Mini Ramp", type = "quarter", x = -22f, z = 24f, w = 10f, l = 4f, h = 2.4f, yaw = 0f });
            Ramps.Add(new RampDef { id = 5, name = "Fun Box", type = "wedge", x = 8f, z = -28f, w = 5f, l = 6f, h = 1.8f, yaw = 0f });
            Ramps.Add(new RampDef { id = 6, name = "Bowl Corner", type = "quarter", x = 24f, z = -20f, w = 9f, l = 5f, h = 3.6f, yaw = 120f });

            // Rails (a/b are Vector3).
            Rails.Add(new RailDef(1, "Long Rail", "rail", new Vector3(-10f, 0.75f, -5f), new Vector3(10f, 0.75f, -5f)));
            Rails.Add(new RailDef(2, "Ledge", "ledge", new Vector3(-14f, 0.45f, 8f), new Vector3(-4f, 0.45f, 8f)));
            Rails.Add(new RailDef(3, "Down Rail", "rail", new Vector3(6f, 1.3f, 12f), new Vector3(14f, 0.5f, 16f)));
            Rails.Add(new RailDef(4, "Flat Rail", "rail", new Vector3(-20f, 0.6f, -20f), new Vector3(-10f, 0.6f, -20f)));
            Rails.Add(new RailDef(5, "Quarter Coping", "rail", new Vector3(18f, 4.2f, 2f), new Vector3(18f, 4.2f, 8f)));
            Rails.Add(new RailDef(6, "Bowl Edge", "rail", new Vector3(24f, 3.6f, -20f), new Vector3(24f, 3.6f, -15f)));
            Rails.Add(new RailDef(7, "Hubba", "ledge", new Vector3(2f, 0.45f, -20f), new Vector3(8f, 0.45f, -20f)));
            Rails.Add(new RailDef(8, "Manual Pad", "ledge", new Vector3(-8f, 0.35f, 18f), new Vector3(2f, 0.35f, 18f)));

            // Hazards.
            Hazards.Add(new HazardDef { axis = "x", fixedCoord = 0f, baseCoord = 0f, amp = 8f, speed = 0.7f, phase = 0f });
            Hazards.Add(new HazardDef { axis = "z", fixedCoord = 0f, baseCoord = 0f, amp = 6f, speed = 0.9f, phase = 1.2f });

            // Gates (for Time Attack).
            Gates.Add(new GateDef { x = -15f, y = 0f, z = -10f, ry = 0f });
            Gates.Add(new GateDef { x = 18f, y = 0f, z = 5f, ry = 90f });
            Gates.Add(new GateDef { x = 0f, y = 0f, z = 26f, ry = 45f });
            Gates.Add(new GateDef { x = -22f, y = 0f, z = 24f, ry = 0f });
            Gates.Add(new GateDef { x = 8f, y = 0f, z = -28f, ry = 0f });
            Gates.Add(new GateDef { x = 24f, y = 0f, z = -20f, ry = 120f });
            Gates.Add(new GateDef { x = 0f, y = 0f, z = 0f, ry = 0f });

            // Coins.
            for (int i = 0; i < 12; i++)
            {
                float a = (i / 12f) * Mathf.PI * 2f;
                Coins.Add(new CoinDef { x = Mathf.Cos(a) * 12f, y = 1.2f, z = Mathf.Sin(a) * 12f });
            }

            // Achievements.
            Achievements["firstland"] = new[] { "First Landing", "Land your first trick." };
            Achievements["trickmaster"] = new[] { "Trick Master", "Complete all required tricks." };
            Achievements["coinrush"] = new[] { "Coin Collector", "Collect all coins." };
            Achievements["hazardrun"] = new[] { "Hazard Runner", "Finish Hazard Run." };

            // Locker items.
            Locker["decks"] = new[] { "Maple", "Carbon", "Neon" };
            Locker["hoodies"] = new[] { "Lime", "Cream", "Black" };
            Locker["wheels"] = new[] { "White", "Pink", "Blue" };
        }

        public static IWorldQuery CreateWorldQuery()
        {
            BuildData();
            return new PlazaWorldQuery();
        }

        private class PlazaWorldQuery : IWorldQuery
        {
            public IReadOnlyList<RailDef> Rails => HarborPlaza.Rails;
            public Rect Bounds => HarborPlaza.BoundsRect;
            public GroundInfo GetGroundInfo(float x, float z)
            {
                float h = 0f; RampDef ramp = null; Vector3 normal = Vector3.up;
                foreach (var r in HarborPlaza.Ramps)
                {
                    float dx = x - r.x, dz = z - r.z;
                    float cy = Mathf.Cos(r.yaw * Mathf.Deg2Rad), sy = Mathf.Sin(r.yaw * Mathf.Deg2Rad);
                    float lx = dx * cy + dz * sy;
                    float lz = -dx * sy + dz * cy;
                    if (Mathf.Abs(lx) <= r.w * 0.5f && Mathf.Abs(lz) <= r.l * 0.5f)
                    {
                        float t = Mathf.Clamp01((lz + r.l * 0.5f) / r.l);
                        h = r.h * r.Profile(t);
                        ramp = r;
                        float slope = r.h / r.l * r.Profile(Mathf.Clamp01(t + 0.001f)) - r.h / r.l * r.Profile(Mathf.Clamp01(t - 0.001f));
                        normal = new Vector3(-slope * sy, 1f, -slope * cy).normalized;
                        break;
                    }
                }
                return new GroundInfo { h = h, ramp = ramp, normal = normal };
            }
        }

        // ============================================================ materials
        public static Material MakeMat(Color color, float smoothness)
        {
            var m = new Material(Shader.Find("Standard"));
            m.color = color;
            m.SetFloat("_Smoothness", smoothness);
            m.SetFloat("_Metallic", 0f);
            return m;
        }

        // ============================================================ world build
        public static void BuildWorld()
        {
            BuildData();
            // ground plane
            GameObject ground = GameObject.CreatePrimitive(PrimitiveType.Plane);
            ground.name = "Ground";
            ground.transform.localScale = new Vector3(5.7f, 1f, 9.05f);
            ground.transform.position = new Vector3(0f, 0f, 2.75f);
            var gmat = MakeMat(new Color(0.18f, 0.2f, 0.22f), 0.15f);
            ground.GetComponent<Renderer>().sharedMaterial = gmat;

            // Ramps
            foreach (var r in Ramps)
            {
                BuildRamp(r);
            }
            // Rails
            foreach (var rail in Rails)
            {
                BuildRail(rail);
            }
            // Hazards (moving bars)
            foreach (var hz in Hazards)
            {
                BuildHazard(hz);
            }
            // Gates
            for (int i = 0; i < Gates.Count; i++)
            {
                BuildGate(i, Gates[i]);
            }
            // Coins
            for (int i = 0; i < Coins.Count; i++)
            {
                BuildCoin(i, Coins[i]);
            }
        }

        private static void BuildRamp(RampDef r)
        {
            GameObject go = new GameObject("Ramp " + r.id);
            float cy = Mathf.Cos(r.yaw * Mathf.Deg2Rad), sy = Mathf.Sin(r.yaw * Mathf.Deg2Rad);
            go.transform.position = new Vector3(r.x, 0f, r.z);
            go.transform.rotation = Quaternion.Euler(0f, r.yaw, 0f);
            // Use a scaled cube as a stand-in wedge.
            GameObject body = GameObject.CreatePrimitive(PrimitiveType.Cube);
            body.transform.SetParent(go.transform, false);
            body.transform.localScale = new Vector3(r.w, r.h, r.l);
            body.transform.localPosition = new Vector3(0f, r.h * 0.5f, 0f);
            body.GetComponent<Renderer>().sharedMaterial = MakeMat(new Color(0.28f, 0.3f, 0.34f), 0.2f);
            Destroy(body.GetComponent<Collider>());
        }

        private static void BuildRail(RailDef rail)
        {
            GameObject go = new GameObject("Rail " + rail.id);
            Vector3 mid = (rail.a + rail.b) * 0.5f;
            go.transform.position = mid;
            float len = rail.lengthXZ;
            go.transform.rotation = Quaternion.LookRotation(new Vector3(rail.b.x - rail.a.x, 0f, rail.b.z - rail.a.z));
            GameObject body = GameObject.CreatePrimitive(PrimitiveType.Cube);
            body.transform.SetParent(go.transform, false);
            body.transform.localScale = new Vector3(rail.width, 0.12f, len);
            body.transform.localPosition = Vector3.zero;
            body.GetComponent<Renderer>().sharedMaterial = MakeMat(new Color(0.62f, 0.65f, 0.68f), 0.7f);
            Destroy(body.GetComponent<Collider>());
        }

        private static void BuildHazard(HazardDef hz)
        {
            GameObject go = new GameObject("Hazard");
            go.transform.position = Vector3.zero;
            GameObject bar = GameObject.CreatePrimitive(PrimitiveType.Cube);
            bar.transform.SetParent(go.transform, false);
            bar.transform.localScale = new Vector3(1f, 0.4f, 1f);
            bar.GetComponent<Renderer>().sharedMaterial = MakeMat(new Color(1f, 0.35f, 0.3f), 0.3f);
            Destroy(bar.GetComponent<Collider>());
        }

        private static void BuildGate(int i, GateDef g)
        {
            GameObject go = new GameObject("Gate " + i);
            go.transform.position = new Vector3(g.x, g.y, g.z);
            go.transform.rotation = Quaternion.Euler(0f, g.ry, 0f);
            GameObject body = GameObject.CreatePrimitive(PrimitiveType.Cube);
            body.transform.SetParent(go.transform, false);
            body.transform.localScale = new Vector3(3f, 2f, 0.2f);
            body.GetComponent<Renderer>().sharedMaterial = MakeMat(new Color(0.3f, 0.8f, 1f, 0.5f), 0.4f);
            Destroy(body.GetComponent<Collider>());
        }

        private static void BuildCoin(int i, CoinDef c)
        {
            GameObject go = new GameObject("Coin " + i);
            go.transform.position = new Vector3(c.x, c.y, c.z);
            GameObject body = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            body.transform.SetParent(go.transform, false);
            body.transform.localScale = Vector3.one * 0.6f;
            body.GetComponent<Renderer>().sharedMaterial = MakeMat(new Color(1f, 0.82f, 0.3f), 0.6f);
            Destroy(body.GetComponent<Collider>());
        }

        public static void Box(string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat)
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = scale;
            go.GetComponent<Renderer>().sharedMaterial = mat;
            Destroy(go.GetComponent<Collider>());
        }
    }
}
