using UnityEngine;
using UnityEngine.EventSystems;

namespace Streetline
{
    /// <summary>Pointer-driven virtual stick. Reports a clamped Vector2 in [-1, 1].</summary>
    public class TouchJoystick : MonoBehaviour, IPointerDownHandler, IDragHandler, IPointerUpHandler
    {
        public InputRouter input;
        public RectTransform knob;
        public float knobRadius = 46f;

        private RectTransform rect;

        private void Awake()
        {
            rect = (RectTransform)transform;
        }

        public void OnPointerDown(PointerEventData eventData) => UpdateStick(eventData);

        public void OnDrag(PointerEventData eventData) => UpdateStick(eventData);

        public void OnPointerUp(PointerEventData eventData)
        {
            if (knob != null) knob.anchoredPosition = Vector2.zero;
            if (input != null) input.SetJoystick(Vector2.zero);
        }

        private void UpdateStick(PointerEventData eventData)
        {
            if (rect == null) rect = (RectTransform)transform;
            if (!RectTransformUtility.ScreenPointToLocalPointInRectangle(rect, eventData.position, eventData.pressEventCamera, out Vector2 local)) return;
            float halfW = rect.rect.width * 0.5f, halfH = rect.rect.height * 0.5f;
            Vector2 norm = new Vector2(local.x / Mathf.Max(1f, halfW), local.y / Mathf.Max(1f, halfH));
            if (norm.sqrMagnitude > 1f) norm.Normalize();
            if (input != null) input.SetJoystick(norm);
            if (knob != null) knob.anchoredPosition = new Vector2(norm.x * knobRadius, norm.y * knobRadius);
        }
    }
}
