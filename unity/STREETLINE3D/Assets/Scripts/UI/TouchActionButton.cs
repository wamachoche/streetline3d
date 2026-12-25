using UnityEngine;
using UnityEngine.EventSystems;

namespace Streetline
{
    /// <summary>Touch button: fires an action on press, or holds it while pressed.</summary>
    public class TouchActionButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
    {
        public InputRouter input;
        public string action = "ollie";
        public bool hold;

        private bool down;

        public void Init(InputRouter router, string actionName, bool holdWhilePressed)
        {
            input = router;
            action = actionName;
            hold = holdWhilePressed;
        }

        public void OnPointerDown(PointerEventData eventData)
        {
            down = true;
            if (input == null) return;
            if (hold) input.SetHeld(action, true);
            else input.Press(action);
        }

        public void OnPointerUp(PointerEventData eventData) => Release();

        public void OnPointerExit(PointerEventData eventData) => Release();

        private void OnDisable() => Release();

        private void Release()
        {
            if (!down) return;
            down = false;
            if (hold && input != null) input.SetHeld(action, false);
        }
    }
}
