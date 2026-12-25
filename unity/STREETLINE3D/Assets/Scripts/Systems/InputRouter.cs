using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Streetline
{
    /// <summary>
    /// Collects keyboard (Input System) and on-screen touch input into one
    /// action stream for SkateGame. The touch UI calls Press/SetHeld/SetJoystick.
    /// </summary>
    public class InputRouter : MonoBehaviour
    {
        public float Steer { get; private set; }
        public float Throttle { get; private set; }
        public bool Brake { get; private set; }
        public bool Manual { get; private set; }
        public bool SpinL { get; private set; }
        public bool SpinR { get; private set; }

        public bool PausePressed { get; private set; }
        public bool CameraPressed { get; private set; }
        public bool ResetPressed { get; private set; }

        private readonly List<string> pressed = new List<string>();
        private float joyX, joyY;
        private bool touchBrake, touchManual, touchSpinL, touchSpinR;
        private float lastShoveTime = -10f;
        private bool keyboardShoveDown;

        /// <summary>Called by TouchJoystick every frame while dragging, with each axis in [-1, 1].</summary>
        public void SetJoystick(Vector2 value)
        {
            joyX = Mathf.Clamp(value.x, -1f, 1f);
            joyY = Mathf.Clamp(value.y, -1f, 1f);
        }

        /// <summary>Called by touch action buttons on pointer down.</summary>
        public void Press(string action)
        {
            if (string.IsNullOrEmpty(action)) return;
            if (action == "shove")
            {
                float now = Time.unscaledTime;
                if (now - lastShoveTime < 0.32f)
                {
                    lastShoveTime = -10f;
                    pressed.Add("shove360");
                }
                else
                {
                    lastShoveTime = now;
                    pressed.Add("shove");
                }
                return;
            }
            pressed.Add(action);
        }

        public void SetHeld(string action, bool held)
        {
            switch (action)
            {
                case "brake": touchBrake = held; break;
                case "manual": touchManual = held; break;
                case "spinL": touchSpinL = held; break;
                case "spinR": touchSpinR = held; break;
            }
        }

        public List<string> ConsumePressed()
        {
            var outList = new List<string>(pressed);
            pressed.Clear();
            return outList;
        }

        public void ClearAll()
        {
            pressed.Clear();
            SetJoystick(Vector2.zero);
            touchBrake = touchManual = touchSpinL = touchSpinR = false;
            Steer = Throttle = 0f;
            Brake = Manual = SpinL = SpinR = false;
        }

        private void Update()
        {
            PausePressed = false;
            CameraPressed = false;
            ResetPressed = false;

            float kx = 0f, ky = 0f;
            bool kBrake = false, kManual = false, kSpinL = false, kSpinR = false;
            Keyboard kb = Keyboard.current;
            if (kb != null)
            {
                if (kb[Key.A].isPressed || kb[Key.LeftArrow].isPressed) kx -= 1f;
                if (kb[Key.D].isPressed || kb[Key.RightArrow].isPressed) kx += 1f;
                if (kb[Key.W].isPressed || kb[Key.UpArrow].isPressed) ky += 1f;
                if (kb[Key.S].isPressed || kb[Key.DownArrow].isPressed) ky -= 1f;

                kBrake = kb[Key.B].isPressed;
                kManual = kb[Key.LeftShift].isPressed || kb[Key.C].isPressed;
                kSpinL = kb[Key.Q].isPressed;
                kSpinR = kb[Key.E].isPressed;

                if (kb[Key.Space].wasPressedThisFrame) pressed.Add("ollie");
                if (kb[Key.J].wasPressedThisFrame) pressed.Add("kickflip");
                if (kb[Key.K].wasPressedThisFrame) pressed.Add("heelflip");
                if (kb[Key.X].wasPressedThisFrame) pressed.Add("shove360");
                if (kb[Key.F].wasPressedThisFrame) pressed.Add("grind");
                if (kb[Key.R].wasPressedThisFrame) ResetPressed = true;
                if (kb[Key.V].wasPressedThisFrame) CameraPressed = true;
                if (kb[Key.P].wasPressedThisFrame || kb[Key.Escape].wasPressedThisFrame) PausePressed = true;

                bool shoveDown = kb[Key.L].isPressed;
                if (shoveDown && !keyboardShoveDown) Press("shove");
                keyboardShoveDown = shoveDown;
            }

            Steer = Mathf.Clamp(kx + joyX, -1f, 1f);
            Throttle = Mathf.Clamp(ky + joyY, -1f, 1f);
            Brake = kBrake || touchBrake;
            Manual = kManual || touchManual;
            SpinL = kSpinL || touchSpinL;
            SpinR = kSpinR || touchSpinR;
        }
    }
}
