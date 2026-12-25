using UnityEngine;

namespace Streetline
{
    /// <summary>
    /// Skater + skateboard. By default builds a procedural rider (no external
    /// assets). When <see cref="importedCharacterPrefab"/> is assigned, it
    /// instantiates that model instead and drives it with an Animator, while
    /// keeping the procedural skateboard. Use this to drop in a character FBX/GLB
    /// exported from another tool.
    /// </summary>
    public class SkaterRig : MonoBehaviour
    {
        public Transform boardPivot;
        public Transform riderRoot;
        public Transform torso;
        public Transform head;
        public Transform legL, legR, armL, armR;
        private Renderer deckRenderer, hoodieRenderer;

        // Imported character support.
        public GameObject importedCharacterPrefab;
        public RuntimeAnimatorController animatorController;
        public float importedScale = 1f;
        public Vector3 importedOffset = Vector3.zero;
        public bool usingImported { get; private set; }
        public Animator animator { get; private set; }

        public void Build(Color deckColor, Color hoodieColor)
        {
            if (importedCharacterPrefab == null)
            {
                importedCharacterPrefab = Resources.Load<GameObject>("STREETLINE_Character");
                if (importedCharacterPrefab == null)
                    importedCharacterPrefab = Resources.Load<GameObject>("Character");
            }
            BuildBoard(deckColor);

            if (importedCharacterPrefab != null)
            {
                BuildImported(hoodieColor);
            }
            else
            {
                BuildProcedural(hoodieColor);
            }
        }

        private void BuildBoard(Color deckColor)
        {
            Material deckMat = HarborPlaza.MakeMat(deckColor, 0.35f);
            Material gripMat = HarborPlaza.MakeMat(new Color(0.08f, 0.09f, 0.1f), 0.1f);
            Material wheelMat = HarborPlaza.MakeMat(new Color(0.92f, 0.9f, 0.84f), 0.25f);
            Material metalMat = HarborPlaza.MakeMat(new Color(0.6f, 0.63f, 0.66f), 0.8f);

            boardPivot = new GameObject("Board Pivot").transform;
            boardPivot.SetParent(transform, false);
            boardPivot.localPosition = new Vector3(0f, 0.16f, 0f);

            GameObject deck = HarborPlaza.Box("Deck", boardPivot, Vector3.zero, new Vector3(0.24f, 0.035f, 0.82f), deckMat);
            deck.transform.localPosition = Vector3.zero;
            deckRenderer = deck.GetComponent<Renderer>();
            GameObject grip = HarborPlaza.Box("Grip", boardPivot, Vector3.zero, new Vector3(0.235f, 0.012f, 0.8f), gripMat);
            grip.transform.localPosition = new Vector3(0f, 0.022f, 0f);
            foreach (float sx in new[] { -0.095f, 0.095f })
            {
                foreach (float sz in new[] { -0.27f, 0.27f })
                {
                    GameObject wheel = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                    wheel.name = "Wheel";
                    wheel.transform.SetParent(boardPivot, false);
                    wheel.transform.localPosition = new Vector3(sx, -0.075f, sz);
                    wheel.transform.localRotation = Quaternion.Euler(0f, 0f, 90f);
                    wheel.transform.localScale = new Vector3(0.11f, 0.035f, 0.11f);
                    wheel.GetComponent<Renderer>().sharedMaterial = wheelMat;
                    Destroy(wheel.GetComponent<Collider>());
                }
                HarborPlaza.Box("Truck", boardPivot, Vector3.zero, new Vector3(0.17f, 0.035f, 0.055f), metalMat)
                    .transform.localPosition = new Vector3(0f, -0.042f, sx < 0 ? -0.27f : 0.27f);
            }
        }

        private void BuildProcedural(Color hoodieColor)
        {
            Material hoodMat = HarborPlaza.MakeMat(hoodieColor, 0.15f);
            Material skinMat = HarborPlaza.MakeMat(new Color(0.72f, 0.5f, 0.36f), 0.2f);
            Material pantMat = HarborPlaza.MakeMat(new Color(0.1f, 0.11f, 0.13f), 0.12f);
            Material shoeMat = HarborPlaza.MakeMat(new Color(0.9f, 0.88f, 0.82f), 0.2f);
            Material capMat = HarborPlaza.MakeMat(new Color(0.09f, 0.1f, 0.12f), 0.2f);

            riderRoot = new GameObject("Rider").transform;
            riderRoot.SetParent(transform, false);
            riderRoot.localPosition = new Vector3(0f, 0.2f, 0f);

            GameObject torsoGo = HarborPlaza.Box("Torso", riderRoot, Vector3.zero, new Vector3(0.42f, 0.56f, 0.26f), hoodMat);
            torso = torsoGo.transform;
            torso.localPosition = new Vector3(0f, 0.62f, 0f);
            hoodieRenderer = torsoGo.GetComponent<Renderer>();
            GameObject headGo = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            headGo.name = "Head";
            headGo.transform.SetParent(riderRoot, false);
            headGo.transform.localPosition = new Vector3(0f, 1.08f, 0f);
            headGo.transform.localScale = Vector3.one * 0.3f;
            headGo.GetComponent<Renderer>().sharedMaterial = skinMat;
            Destroy(headGo.GetComponent<Collider>());
            head = headGo.transform;
            GameObject cap = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            cap.name = "Beanie";
            cap.transform.SetParent(head, false);
            cap.transform.localPosition = new Vector3(0f, 0.22f, -0.02f);
            cap.transform.localScale = new Vector3(1.03f, 0.62f, 1.03f);
            cap.GetComponent<Renderer>().sharedMaterial = capMat;
            Destroy(cap.GetComponent<Collider>());

            legL = Limb("Leg L", riderRoot, new Vector3(-0.12f, 0.18f, 0f), new Vector3(0.15f, 0.62f, 0.18f), pantMat);
            legR = Limb("Leg R", riderRoot, new Vector3(0.12f, 0.18f, 0f), new Vector3(0.15f, 0.62f, 0.18f), pantMat);
            armL = Limb("Arm L", riderRoot, new Vector3(-0.3f, 0.72f, 0f), new Vector3(0.12f, 0.5f, 0.14f), hoodMat);
            armR = Limb("Arm R", riderRoot, new Vector3(0.3f, 0.72f, 0f), new Vector3(0.12f, 0.5f, 0.14f), hoodMat);
            HarborPlaza.Box("Shoe L", legL, Vector3.zero, new Vector3(0.16f, 0.09f, 0.28f), shoeMat).transform.localPosition = new Vector3(0f, -0.55f, 0.06f);
            HarborPlaza.Box("Shoe R", legR, Vector3.zero, new Vector3(0.16f, 0.09f, 0.28f), shoeMat).transform.localPosition = new Vector3(0f, -0.55f, 0.06f);
            usingImported = false;
        }

        private void BuildImported(Color hoodieColor)
        {
            GameObject instance = Instantiate(importedCharacterPrefab, transform);
            instance.name = "Imported Rider";
            instance.transform.localPosition = importedOffset;
            instance.transform.localRotation = Quaternion.identity;
            instance.transform.localScale = Vector3.one * Mathf.Max(0.001f, importedScale);

            // Normalize height to ~1.8m if the model is far off.
            Bounds b = ComputeBounds(instance);
            if (b.size.y > 0.01f)
            {
                float targetHeight = 1.75f;
                float s = targetHeight / b.size.y;
                if (s < 0.5f || s > 2f) s = 1f;
                instance.transform.localScale = Vector3.one * (importedScale * s);
            }

            riderRoot = instance.transform;
            torso = FindChild(instance.transform, "Torso", "Chest", "Spine", "UpperBody");
            head = FindChild(instance.transform, "Head");
            legL = FindChild(instance.transform, "Leg L", "LeftLeg", "LeftUpLeg");
            legR = FindChild(instance.transform, "Leg R", "RightLeg", "RightUpLeg");
            armL = FindChild(instance.transform, "Arm L", "LeftArm", "LeftUpperArm");
            armR = FindChild(instance.transform, "Arm R", "RightArm", "RightUpperArm");

            animator = instance.GetComponentInChildren<Animator>();
            if (animator == null) animator = instance.AddComponent<Animator>();
            if (animatorController != null) animator.runtimeAnimatorController = animatorController;
            animator.applyRootMotion = false;

            // Best-effort hoodie color update on renderers whose name contains hoodie/shirt/torso.
            foreach (Renderer r in instance.GetComponentsInChildren<Renderer>())
            {
                string n = r.gameObject.name.ToLowerInvariant();
                if (n.Contains("hoodie") || n.Contains("shirt") || n.Contains("torso") || n.Contains("jacket"))
                {
                    if (r.sharedMaterial != null)
                    {
                        Material m = new Material(r.sharedMaterial);
                        m.color = hoodieColor;
                        r.sharedMaterial = m;
                    }
                }
            }
            hoodieRenderer = null;
            usingImported = true;
        }

        private static Transform FindChild(Transform root, params string[] names)
        {
            if (root == null) return null;
            foreach (string name in names)
            {
                Transform t = root.Find(name);
                if (t != null) return t;
                foreach (Transform c in root.GetComponentsInChildren<Transform>())
                {
                    if (c.name.Equals(name, System.StringComparison.OrdinalIgnoreCase)) return c;
                }
            }
            return root;
        }

        private static Bounds ComputeBounds(GameObject go)
        {
            Renderer[] rs = go.GetComponentsInChildren<Renderer>();
            if (rs.Length == 0) return new Bounds(go.transform.position, Vector3.one);
            Bounds b = rs[0].bounds;
            for (int i = 1; i < rs.Length; i++) b.Encapsulate(rs[i].bounds);
            return b;
        }

        private static Transform Limb(string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat)
        {
            GameObject go = HarborPlaza.Box(name, parent, Vector3.zero, scale, mat);
            go.transform.localPosition = localPos;
            return go.transform;
        }

        public void ApplyLook(Color deckColor, Color hoodieColor)
        {
            if (deckRenderer != null) deckRenderer.sharedMaterial = HarborPlaza.MakeMat(deckColor, 0.35f);
            if (hoodieRenderer != null) hoodieRenderer.sharedMaterial = HarborPlaza.MakeMat(hoodieColor, 0.15f);
            if (usingImported)
            {
                foreach (Renderer r in GetComponentsInChildren<Renderer>())
                {
                    string n = r.gameObject.name.ToLowerInvariant();
                    if (n.Contains("hoodie") || n.Contains("shirt") || n.Contains("torso") || n.Contains("jacket"))
                    {
                        if (r.sharedMaterial != null)
                        {
                            Material m = new Material(r.sharedMaterial);
                            m.color = hoodieColor;
                            r.sharedMaterial = m;
                        }
                    }
                }
            }
        }

        public void Sync(SkatePhysics p, float dt)
        {
            transform.position = new Vector3(p.x, p.y, p.z);
            transform.rotation = Quaternion.Euler(0f, p.yaw * Mathf.Rad2Deg, 0f);

            bool bail = p.bailTime >= 0f;
            float roll = bail ? p.boardRoll : p.boardRoll;
            float yaw = bail ? p.boardYaw : p.boardYaw;
            boardPivot.localRotation = Quaternion.Euler(0f, yaw * Mathf.Rad2Deg, roll * Mathf.Rad2Deg);
            if (bail)
            {
                float t = Mathf.Clamp01(p.bailTime / 0.7f);
                boardPivot.localPosition = new Vector3(Mathf.Sin(p.bailTime * 18f) * 0.5f * t, 0.16f + Mathf.Sin(t * Mathf.PI) * 0.6f, 0.2f);
            }
            else
            {
                boardPivot.localPosition = new Vector3(0f, 0.16f, 0f);
            }

            bool grinding = p.grind != null;
            float crouch = grinding ? 0.82f : (!p.grounded ? 0.88f : p.pushing ? 0.95f : 1f);
            float slide = grinding ? p.grind.balance * 24f : p.manual ? p.manualBalance * 22f : p.slideAngle * Mathf.Rad2Deg;

            if (usingImported)
            {
                if (riderRoot != null)
                {
                    riderRoot.localRotation = Quaternion.Euler(bail ? -p.bailTime * 70f : 0f, 0f, -slide);
                    riderRoot.localPosition = importedOffset + new Vector3(0f, 0.2f - (1f - crouch) * 0.22f, 0f);
                }
                if (animator != null)
                {
                    animator.SetFloat("Speed", Mathf.Abs(p.speed));
                    animator.SetBool("Grounded", p.grounded);
                    animator.SetBool("Grinding", grinding);
                    animator.SetBool("Manual", p.manual);
                    animator.SetBool("Bail", bail);
                }
            }
            else
            {
                riderRoot.localRotation = Quaternion.Euler(bail ? -p.bailTime * 70f : 0f, 0f, -slide);
                riderRoot.localPosition = new Vector3(0f, 0.2f - (1f - crouch) * 0.22f, 0f);
                torso.localScale = new Vector3(0.42f, 0.56f * crouch, 0.26f);

                float steerLean = p.controls.steer * 12f;
                if (armL != null) armL.localRotation = Quaternion.Euler(steerLean - (p.grounded ? 0f : 30f), 0f, 18f + p.controls.steer * 14f);
                if (armR != null) armR.localRotation = Quaternion.Euler(-steerLean - (p.grounded ? 0f : 30f), 0f, -18f + p.controls.steer * 14f);
            }
        }

        public void MenuPose(float time)
        {
            transform.position = new Vector3(4.8f, 0f, 12f);
            transform.rotation = Quaternion.Euler(0f, 52f, 0f);
            boardPivot.localRotation = Quaternion.identity;
            boardPivot.localPosition = new Vector3(0f, 0.16f, 0f);
            if (usingImported)
            {
                if (riderRoot != null)
                    riderRoot.localPosition = importedOffset + new Vector3(0f, 0.2f + Mathf.Sin(time * 1.4f) * 0.012f, 0f);
                if (animator != null) animator.SetFloat("Speed", 0f);
            }
            else
            {
                riderRoot.localPosition = new Vector3(0f, 0.2f + Mathf.Sin(time * 1.4f) * 0.012f, 0f);
                riderRoot.localRotation = Quaternion.identity;
            }
        }
    }
}
