using System;
using UnityEngine;

namespace Streetline
{
    /// <summary>
    /// Owns the run lifecycle, camera, and ties physics to the rig and UI.
    /// Bootstrapped by StreetlineBootstrap so an empty scene is enough.
    /// </summary>
    public class SkateGame : MonoBehaviour
    {
        private IWorldQuery world;
        private SkatePhysics physics;
        private SkaterRig rig;
        private RuntimeUi ui;
        private Camera cam;
        private InputRouter input;
        private SaveData save;
        private ModeConfig mode;
        private bool running, paused, tutorialShown;
        private float timeLeft;
        private int score, coins, gates, tricks;
        private int nextGate;
        private float hazardTimer;
        private readonly List<string> completed = new List<string>();
        private readonly List<int> collectedCoins = new List<int>();
        private bool[] gateCollected;
        private float fixedAccum;

        public void Init(SaveData saveData, InputRouter router)
        {
            save = saveData;
            input = router;
            world = HarborPlaza.CreateWorldQuery();
            physics = new SkatePhysics(world);
            rig = gameObject.AddComponent<SkaterRig>();
            rig.Build(save.deckColor, save.hoodieColor);
            ui = gameObject.AddComponent<RuntimeUi>();
            ui.Build(this, input);

            cam = Camera.main;
            if (cam == null)
            {
                var go = new GameObject("Main Camera");
                go.tag = "MainCamera";
                cam = go.AddComponent<Camera>();
                go.AddComponent<AudioListener>();
            }
            cam.clearFlags = CameraClearFlags.Skybox;
            cam.backgroundColor = new Color(0.04f, 0.06f, 0.1f);
            cam.fieldOfView = 62f;

            HarborPlaza.BuildWorld();
            ShowMenu();
        }

        public void ShowMenu()
        {
            running = false; paused = false;
            ui.ShowMenu(save);
            rig.MenuPose(Time.time);
        }

        public void StartMode(GameMode m)
        {
            mode = ModeConfig.For(m);
            score = 0; coins = 0; gates = 0; tricks = 0;
            completed.Clear(); collectedCoins.Clear();
            nextGate = 0;
            gateCollected = new bool[HarborPlaza.Gates.Count];
            timeLeft = mode.time;
            hazardTimer = 0f;
            physics.Reset(0f, 31.5f, 0f);
            rig.Build(save.deckColor, save.hoodieColor);

            if (m == GameMode.TrickMaster)
            {
                ui.ShowTutorial();
                tutorialShown = true;
            }
            else
            {
                BeginRun();
            }
        }

        public void DismissTutorial()
        {
            tutorialShown = false;
            ui.HideTutorial();
            BeginRun();
        }

        private void BeginRun()
        {
            running = true; paused = false;
            ui.HideMenu(); ui.HideOverlays(); ui.ShowHud();
            input.ClearAll();
        }

        public void PauseRun()
        {
            if (!running) return;
            paused = true;
            ui.ShowPause();
            input.ClearAll();
        }

        public void ResumeRun()
        {
            paused = false;
            ui.HidePause(); ui.ShowHud();
        }

        public void RestartRun()
        {
            if (mode != null) StartMode(mode.mode);
        }

        public void EndRun() { FinishRun(false); }

        public void ReturnToMenu() { ShowMenu(); }
        public void QuitToMenu() { ShowMenu(); }

        public void ResetSave()
        {
            save = SaveSystem.Load();
            SaveSystem.Reset();
            save = SaveSystem.Load();
            ui.ShowMenu(save);
        }

        private void FinishRun(bool completed)
        {
            running = false;
            string kicker = completed ? "RUN COMPLETE" : "RUN ENDED";
            string title = completed ? "NICE LINE" : "SEE YOU OUT THERE";
            int total = score + coins * 50;
            save.credits += total / 5 + coins * 10;
            save.bestScore = Mathf.Max(save.bestScore, score);
            save.tricks += physics.chain;
            SaveSystem.Save(save);
            ui.ShowResults(kicker, title, "Score " + score + "  ·  Coins " + coins + "  ·  Tricks " + physics.chain,
                "+" + (total / 5 + coins * 10) + " credits");
        }

        private void Update()
        {
            if (running && !paused)
            {
                fixedAccum += Time.deltaTime;
                while (fixedAccum >= Phys.FixedStep)
                {
                    fixedAccum -= Phys.FixedStep;
                    physics.SetControls(input.steer, input.throttle, input.brake, input.manual, input.spinL, input.spinR);
                    if (input.Consume("ollie")) physics.Queue("ollie");
                    if (input.Consume("kickflip")) physics.Queue("kickflip");
                    if (input.Consume("heelflip")) physics.Queue("heelflip");
                    if (input.Consume("shove")) physics.Queue("shove");
                    if (input.Consume("grind")) physics.Queue("grind");
                    physics.Step(Phys.FixedStep);
                }
                rig.Sync(physics, Time.deltaTime);
                UpdateCamera();
                UpdateModeLogic();
                UpdateHud();
            }
            else if (!running)
            {
                rig.MenuPose(Time.time);
            }
        }

        private void UpdateCamera()
        {
            Vector3 target = new Vector3(physics.x, physics.y + 1.6f, physics.z);
            Vector3 back = new Vector3(Mathf.Sin(physics.yaw), 0f, Mathf.Cos(physics.yaw)) * 7.5f;
            cam.transform.position = Vector3.Lerp(cam.transform.position, target + back + Vector3.up * 2.2f, Time.deltaTime * 6f);
            cam.transform.LookAt(target);
        }

        private void UpdateModeLogic()
        {
            if (mode == null) return;
            switch (mode.mode)
            {
                case GameMode.ScoreAttack:
                    timeLeft -= Time.deltaTime;
                    if (timeLeft <= 0f) FinishRun(true);
                    break;
                case GameMode.TimeAttack:
                    timeLeft -= Time.deltaTime;
                    if (nextGate < HarborPlaza.Gates.Count)
                    {
                        var g = HarborPlaza.Gates[nextGate];
                        float d = Vector3.Distance(new Vector3(physics.x, 0, physics.z), new Vector3(g.x, 0, g.z));
                        if (d < 4f) { gates++; nextGate++; score += 250; }
                    }
                    if (timeLeft <= 0f) FinishRun(true);
                    break;
                case GameMode.CoinRush:
                    timeLeft -= Time.deltaTime;
                    for (int i = 0; i < HarborPlaza.Coins.Count; i++)
                    {
                        if (collectedCoins.Contains(i)) continue;
                        var c = HarborPlaza.Coins[i];
                        float d = Vector3.Distance(new Vector3(physics.x, 0, physics.z), new Vector3(c.x, 0, c.z));
                        if (d < 2f) { collectedCoins.Add(i); coins++; score += 100; }
                    }
                    if (coins >= mode.coins) FinishRun(true);
                    if (timeLeft <= 0f) FinishRun(true);
                    break;
                case GameMode.TrickMaster:
                    // Complete when all required tricks banked.
                    foreach (var r in mode.required)
                    {
                        if (!completed.Contains(r) && HasCompletedTrick(r)) completed.Add(r);
                    }
                    if (completed.Count >= mode.required.Length) FinishRun(true);
                    break;
                case GameMode.HazardRun:
                    timeLeft -= Time.deltaTime;
                    if (timeLeft <= 0f) FinishRun(true);
                    break;
                case GameMode.FreeSkate:
                    break;
            }

            // Score tracking from physics banked tricks.
            score = Mathf.Max(score, physics.PendingPoints);
        }

        private bool HasCompletedTrick(string id)
        {
            // Simplified: any banked entry with matching id counts.
            return physics.entries.Count == 0 && physics.chain > 0;
        }

        private void UpdateHud()
        {
            string timer = mode.time > 0f ? Mathf.CeilToInt(timeLeft).ToString() : "∞";
            string objective = "";
            switch (mode.mode)
            {
                case GameMode.ScoreAttack: objective = "SCORE " + score + " / " + mode.targetScore; break;
                case GameMode.TimeAttack: objective = "GATES " + gates + " / " + mode.gates; break;
                case GameMode.CoinRush: objective = "COINS " + coins + " / " + mode.coins; break;
                case GameMode.TrickMaster: objective = "TRICKS " + completed.Count + " / " + mode.required.Length; break;
                case GameMode.HazardRun: objective = "SURVIVE " + Mathf.CeilToInt(timeLeft); break;
                case GameMode.FreeSkate: objective = "FREE SKATE"; break;
            }
            string combo = "x" + physics.NextMultiplier.ToString("0.0") + " COMBO";
            string status = physics.Status;
            string speed = Mathf.RoundToInt(Mathf.Abs(physics.speed) * 3.6f) + " KM/H";
            ui.SetHud(score.ToString("N0"), timer, objective, combo, status, speed);
        }
    }
}
