using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem.UI;
using UnityEngine.UI;

namespace Streetline
{
    /// <summary>
    /// Code-built UGUI screens (menu, HUD with touch controls, tutorial, pause,
    /// results). No prefabs or scene assets are required. Styles are deliberately
    /// simple flat panels so this compiles and runs without external art.
    /// </summary>
    public class RuntimeUi : MonoBehaviour
    {
        private static Font cachedFont;

        private SkateGame game;
        private InputRouter input;
        private Canvas canvas;

        private GameObject menuPanel, hudPanel, tutorialPanel, pausePanel, resultsPanel;
        private Text menuStats, hudScore, hudTimer, hudObjective, hudCombo, hudStatus, hudSpeed;
        private Text resultKicker, resultTitle, resultSub, resultRewards;

        private readonly Color lime = new Color(0.85f, 1f, 0.25f);
        private readonly Color cream = new Color(0.96f, 0.94f, 0.89f);
        private readonly Color muted = new Color(0.66f, 0.68f, 0.72f);
        private readonly Color gold = new Color(1f, 0.82f, 0.4f);
        private readonly Color darkBg = new Color(0.035f, 0.05f, 0.07f, 0.94f);
        private readonly Color panelBg = new Color(0.06f, 0.08f, 0.11f, 0.95f);
        private readonly Color buttonBg = new Color(0.13f, 0.16f, 0.2f, 0.96f);

        private static Font UiFont()
        {
            if (cachedFont != null) return cachedFont;
            foreach (string name in new[] { "LegacyRuntime.ttf", "Arial.ttf" })
            {
                try
                {
                    Font f = Resources.GetBuiltinResource<Font>(name);
                    if (f != null) { cachedFont = f; return f; }
                }
                catch { }
            }
            cachedFont = Font.CreateDynamicFontFromOSFont(new[] { "Arial", "Roboto", "Helvetica", "Liberation Sans" }, 28);
            return cachedFont;
        }

        public void Build(SkateGame owner, InputRouter router)
        {
            game = owner;
            input = router;

            var canvasGo = new GameObject("Streetline Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvasGo.transform.SetParent(transform, false);
            canvas = canvasGo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;
            CanvasScaler scaler = canvasGo.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1280f, 720f);
            scaler.matchWidthOrHeight = 0.5f;

            // Remove any EventSystem that came with a template scene (it may use the
            // legacy StandaloneInputModule) and install the Input System module.
            EventSystem existing = FindFirstObjectByType<EventSystem>();
            if (existing != null) Destroy(existing.gameObject);
            var es = new GameObject("EventSystem", typeof(EventSystem), typeof(InputSystemUIInputModule));
            DontDestroyOnLoad(es);

            BuildMenu();
            BuildHud();
            BuildTutorial();
            BuildPause();
            BuildResults();
            HideOverlays();
            hudPanel.SetActive(false);
            menuPanel.SetActive(true);
        }

        // ============================================================ BUILD HELPERS
        private static RectTransform MakeRect(string name, Transform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform));
            var rt = (RectTransform)go.transform;
            rt.SetParent(parent, false);
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = pivot;
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;
            return rt;
        }

        private Image MakeImage(string name, Transform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 pivot, Vector2 pos, Vector2 size, Color color, bool raycast = false)
        {
            RectTransform rt = MakeRect(name, parent, anchorMin, anchorMax, pivot, pos, size);
            var img = rt.gameObject.AddComponent<Image>();
            img.color = color;
            img.raycastTarget = raycast;
            return img;
        }

        private Text MakeText(string name, Transform parent, string text, int fontSize, Color color, TextAnchor align, Vector2 anchorMin, Vector2 anchorMax, Vector2 pivot, Vector2 pos, Vector2 size, bool bold = false)
        {
            RectTransform rt = MakeRect(name, parent, anchorMin, anchorMax, pivot, pos, size);
            var t = rt.gameObject.AddComponent<Text>();
            t.font = UiFont();
            t.fontSize = fontSize;
            t.color = color;
            t.alignment = align;
            t.text = text;
            t.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
            t.raycastTarget = false;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            return t;
        }

        private Button MakeButton(Transform parent, string label, Vector2 anchor, Vector2 pivot, Vector2 pos, Vector2 size, Color bg, Color fg, Action onClick, int fontSize = 26)
        {
            Image img = MakeImage("Btn " + label, parent, anchor, anchor, pivot, pos, size, bg, true);
            var btn = img.gameObject.AddComponent<Button>();
            btn.targetGraphic = img;
            ColorBlock cb = btn.colors;
            cb.normalColor = Color.white;
            cb.highlightedColor = new Color(1.15f, 1.15f, 1.15f, 1f);
            cb.pressedColor = new Color(0.8f, 0.8f, 0.8f, 1f);
            cb.selectedColor = Color.white;
            cb.fadeDuration = 0.08f;
            btn.colors = cb;
            MakeText("Label", img.transform, label, fontSize, fg, TextAnchor.MiddleCenter, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, true);
            if (onClick != null) btn.onClick.AddListener(() => onClick());
            return btn;
        }

        private void Stretch(Image img)
        {
            RectTransform rt = img.rectTransform;
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
        }

        // ============================================================ SCREENS
        private void BuildMenu()
        {
            Image bg = MakeImage("Main Menu", canvas.transform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, new Color(0.03f, 0.045f, 0.065f, 0.8f), true);
            Stretch(bg);
            menuPanel = bg.gameObject;

            MakeText("Kicker", bg.transform, "HARBOR PLAZA · PROTOTYPE", 18, lime, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(64f, -70f), new Vector2(620f, 28f), true);
            MakeText("Title", bg.transform, "STREETLINE 3D", 96, cream, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(58f, -98f), new Vector2(780f, 108f), true);
            MakeText("Tagline", bg.transform, "Push the line. Own the landing.", 24, cream, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(64f, -214f), new Vector2(600f, 34f));
            menuStats = MakeText("Menu Stats", bg.transform, "", 20, gold, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(64f, -262f), new Vector2(720f, 40f), true);
            MakeText("Hint", bg.transform, "Pick a mode to drop in. Progress saves on this device.", 17, muted, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(64f, -306f), new Vector2(720f, 48f));

            var modes = new List<KeyValuePair<string, GameMode>>
            {
                new KeyValuePair<string, GameMode>("SCORE ATTACK", GameMode.ScoreAttack),
                new KeyValuePair<string, GameMode>("TIME ATTACK", GameMode.TimeAttack),
                new KeyValuePair<string, GameMode>("COIN RUSH", GameMode.CoinRush),
                new KeyValuePair<string, GameMode>("TRICK MASTER", GameMode.TrickMaster),
                new KeyValuePair<string, GameMode>("HAZARD RUN", GameMode.HazardRun),
                new KeyValuePair<string, GameMode>("FREE SKATE", GameMode.FreeSkate)
            };
            for (int i = 0; i < modes.Count; i++)
            {
                GameMode mode = modes[i].Value;
                bool primary = i == 0;
                MakeButton(bg.transform, modes[i].Key, new Vector2(1f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-190f, 215f - i * 72f), new Vector2(320f, 60f),
                    primary ? lime : buttonBg, primary ? new Color(0.06f, 0.08f, 0.04f) : cream, () => game.StartMode(mode), 28);
            }
            MakeButton(bg.transform, "RESET SAVE", new Vector2(1f, 0f), new Vector2(0.5f, 0.5f), new Vector2(-190f, 44f), new Vector2(180f, 40f), new Color(0.2f, 0.1f, 0.11f, 0.9f), new Color(1f, 0.72f, 0.74f), () => game.ResetSave(), 18);
        }

        private void BuildHud()
        {
            Image root = MakeImage("HUD", canvas.transform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, new Color(0f, 0f, 0f, 0f), false);
            Stretch(root);
            hudPanel = root.gameObject;

            hudScore = MakeText("Score", root.transform, "0", 54, cream, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(36f, -24f), new Vector2(360f, 64f), true);
            hudCombo = MakeText("Combo", root.transform, "x1.0 COMBO", 24, lime, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(38f, -92f), new Vector2(360f, 34f), true);
            hudStatus = MakeText("Status", root.transform, "READY", 18, muted, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(38f, -130f), new Vector2(360f, 28f), true);
            hudSpeed = MakeText("Speed", root.transform, "0 KM/H", 18, muted, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(38f, -158f), new Vector2(360f, 28f), true);

            hudObjective = MakeText("Objective", root.transform, "", 24, cream, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -28f), new Vector2(700f, 70f), true);
            hudTimer = MakeText("Timer", root.transform, "", 42, cream, TextAnchor.UpperRight, new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-100f, -24f), new Vector2(200f, 58f), true);

            MakeButton(root.transform, "II", new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-20f, -22f), new Vector2(62f, 54f), buttonBg, cream, () => game.PauseRun(), 24);

            // Virtual joystick, bottom-left.
            Image joy = MakeImage("Joystick", root.transform, new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(0.5f, 0.5f), new Vector2(140f, 140f), new Vector2(176f, 176f), new Color(1f, 1f, 1f, 0.13f), true);
            var joyScript = joy.gameObject.AddComponent<TouchJoystick>();
            Image knob = MakeImage("Knob", joy.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(76f, 76f), new Color(0.85f, 1f, 0.25f, 0.75f), false);
            joyScript.input = input;
            joyScript.knob = knob.rectTransform;
            MakeText("Joy Label", joy.transform, "MOVE", 16, new Color(1f, 1f, 1f, 0.65f), TextAnchor.MiddleCenter, new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, -6f), new Vector2(160f, 24f), true);

            // Action buttons, anchored bottom-right with offsets from the corner.
            MakeAction(root.transform, "OLLIE", "ollie", false, new Vector2(-92f, 88f), new Vector2(108f, 108f), lime, new Color(0.06f, 0.08f, 0.04f), 28);
            MakeAction(root.transform, "KICK", "kickflip", false, new Vector2(-205f, 92f), new Vector2(88f, 62f), buttonBg, cream, 20);
            MakeAction(root.transform, "HEEL", "heelflip", false, new Vector2(-300f, 92f), new Vector2(88f, 62f), buttonBg, cream, 20);
            MakeAction(root.transform, "SHOVE", "shove", false, new Vector2(-205f, 166f), new Vector2(100f, 56f), buttonBg, cream, 19);
            MakeAction(root.transform, "GRIND", "grind", false, new Vector2(-92f, 208f), new Vector2(96f, 56f), buttonBg, cream, 19);
            MakeAction(root.transform, "MANUAL", "manual", true, new Vector2(-300f, 166f), new Vector2(92f, 56f), buttonBg, cream, 18);
            MakeAction(root.transform, "BRAKE", "brake", true, new Vector2(-300f, 236f), new Vector2(88f, 50f), buttonBg, cream, 18);
            MakeAction(root.transform, "SPIN L", "spinL", true, new Vector2(-205f, 236f), new Vector2(88f, 50f), buttonBg, cream, 18);
            MakeAction(root.transform, "SPIN R", "spinR", true, new Vector2(-110f, 284f), new Vector2(88f, 46f), buttonBg, cream, 18);
        }

        private void MakeAction(Transform parent, string label, string action, bool hold, Vector2 pos, Vector2 size, Color bg, Color fg, int fontSize)
        {
            Image img = MakeImage("Act " + label, parent, anchor, anchor, pivot, pos, size, bg, true);
            var btn = img.gameObject.AddComponent<Button>();
            btn.targetGraphic = img;
            MakeText("Label", img.transform, label, fontSize, fg, TextAnchor.MiddleCenter, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, true);
            var touch = img.gameObject.AddComponent<TouchActionButton>();
            touch.Init(input, action, hold);
        }

        private void BuildTutorial()
        {
            Image bg = MakeImage("Tutorial", canvas.transform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, new Color(0.02f, 0.03f, 0.05f, 0.84f), true);
            Stretch(bg);
            tutorialPanel = bg.gameObject;
            Image card = MakeImage("Card", bg.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(980f, 570f), panelBg, true);
            MakeText("Kicker", card.transform, "QUICK START", 18, lime, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(40f, -32f), new Vector2(600f, 28f), true);
            MakeText("Title", card.transform, "FIND YOUR LINE", 58, cream, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(38f, -62f), new Vector2(800f, 70f), true);
            string body =
                "MOVE   W A S D / arrows, or the on-screen stick. Up pushes, left and right carve.\n\n" +
                "POP    SPACE or OLLIE. Carry speed into a ramp for big air.\n\n" +
                "FLIP   J kickflip · K heelflip · L shove (double-tap for 360).\n\n" +
                "SPIN   Hold Q / E or SPIN in the air. For a 360, carry speed into the launch ramp or half-pipe.\n\n" +
                "GRIND  F or GRIND near a rail. Steer to balance and stay on.\n\n" +
                "MANUAL Shift / C or MANUAL. Steer against the drift to balance.\n\n" +
                "Pause with P / Esc or the II button. Bank tricks by landing clean.";
            MakeText("Body", card.transform, body, 21, cream, TextAnchor.UpperLeft, new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(42f, -148f), new Vector2(896f, 330f));
            MakeButton(card.transform, "DROP IN", new Vector2(0.5f, 0f), new Vector2(0.5f, 0.5f), new Vector2(-150f, 52f), new Vector2(260f, 58f), lime, new Color(0.06f, 0.08f, 0.04f), () => game.DismissTutorial(), 28);
            MakeButton(card.transform, "SKIP TIPS", new Vector2(0.5f, 0f), new Vector2(0.5f, 0.5f), new Vector2(150f, 52f), new Vector2(220f, 58f), buttonBg, cream, () => game.DismissTutorial(), 24);
        }

        private void BuildPause()
        {
            Image bg = MakeImage("Pause", canvas.transform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, new Color(0.02f, 0.03f, 0.05f, 0.8f), true);
            Stretch(bg);
            pausePanel = bg.gameObject;
            Image card = MakeImage("Card", bg.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(620f, 520f), panelBg, true);
            MakeText("Kicker", card.transform, "TAKE A BREATH", 18, lime, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -34f), new Vector2(500f, 28f), true);
            MakeText("Title", card.transform, "PAUSED", 68, cream, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -58f), new Vector2(500f, 86f), true);
            MakeButton(card.transform, "RESUME", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 70f), new Vector2(440f, 58f), lime, new Color(0.06f, 0.08f, 0.04f), () => game.ResumeRun(), 28);
            MakeButton(card.transform, "RESTART", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 2f), new Vector2(440f, 58f), buttonBg, cream, () => game.RestartRun(), 26);
            MakeButton(card.transform, "END RUN", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -66f), new Vector2(440f, 58f), buttonBg, cream, () => game.EndRun(), 26);
            MakeButton(card.transform, "MAIN MENU", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -134f), new Vector2(440f, 58f), new Color(0.2f, 0.1f, 0.11f, 0.95f), new Color(1f, 0.72f, 0.74f), () => game.QuitToMenu(), 26);
        }

        private void BuildResults()
        {
            Image bg = MakeImage("Results", canvas.transform, Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, new Color(0.02f, 0.03f, 0.05f, 0.82f), true);
            Stretch(bg);
            resultsPanel = bg.gameObject;
            Image card = MakeImage("Card", bg.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(760f, 540f), panelBg, true);
            resultKicker = MakeText("Kicker", card.transform, "RUN COMPLETE", 18, lime, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -32f), new Vector2(640f, 28f), true);
            resultTitle = MakeText("Title", card.transform, "NICE LINE", 64, cream, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -58f), new Vector2(660f, 80f), true);
            resultSub = MakeText("Sub", card.transform, "", 22, muted, TextAnchor.UpperCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -148f), new Vector2(680f, 80f));
            resultRewards = MakeText("Rewards", card.transform, "", 26, gold, TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -252f), new Vector2(680f, 70f), true);
            MakeButton(card.transform, "RETRY", new Vector2(0.5f, 0f), new Vector2(0.5f, 0.5f), new Vector2(-210f, 52f), new Vector2(190f, 56f), lime, new Color(0.06f, 0.08f, 0.04f), () => game.RetryRun(), 26);
            MakeButton(card.transform, "CHANGE MODE", new Vector2(0.5f, 0f), new Vector2(0.5f, 0.5f), new Vector2(10f, 52f), new Vector2(220f, 56f), buttonBg, cream, () => game.ReturnToMenu(), 24);
            MakeButton(card.transform, "MAIN MENU", new Vector2(0.5f, 0f), new Vector2(0.5f, 0.5f), new Vector2(230f, 52f), new Vector2(200f, 56f), buttonBg, cream, () => game.QuitToMenu(), 24);
        }

        // ============================================================ SHOW / HIDE
        public void HideOverlays()
        {
            if (tutorialPanel != null) tutorialPanel.SetActive(false);
            if (pausePanel != null) pausePanel.SetActive(false);
            if (resultsPanel != null) resultsPanel.SetActive(false);
        }

        public void ShowMenu(SaveData save)
        {
            HideOverlays();
            hudPanel.SetActive(false);
            menuPanel.SetActive(true);
            SetMenuStats(save);
            input.ClearAll();
        }

        public void HideMenu() => menuPanel.SetActive(false);
        public void ShowHud() => hudPanel.SetActive(true);
        public void HideHud() => hudPanel.SetActive(false);
        public void ShowTutorial() { HideOverlays(); hudPanel.SetActive(false); menuPanel.SetActive(false); tutorialPanel.SetActive(true); }
        public void HideTutorial() => tutorialPanel.SetActive(false);
        public void ShowPause() { HideOverlays(); hudPanel.SetActive(false); pausePanel.SetActive(true); }
        public void HidePause() => pausePanel.SetActive(false);

        public void ShowResults(string kicker, string title, string sub, string rewards)
        {
            HideOverlays(); hudPanel.SetActive(false); menuPanel.SetActive(false);
            resultKicker.text = kicker; resultTitle.text = title; resultSub.text = sub; resultRewards.text = rewards;
            resultsPanel.SetActive(true);
        }

        public void SetMenuStats(SaveData s)
        {
            if (menuStats != null) menuStats.text = "LV " + s.Level + "  ·  " + s.credits.ToString("N0") + " CREDS  ·  BEST " + s.bestScore.ToString("N0") + "  ·  TRICKS " + s.tricks;
        }

        public void SetHud(string score, string timer, string objective, string combo, string status, string speed)
        {
            hudScore.text = score; hudTimer.text = timer; hudObjective.text = objective;
            hudCombo.text = combo; hudStatus.text = status; hudSpeed.text = speed;
        }
    }
}
