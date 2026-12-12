using System;
using System.Collections.Generic;

namespace SpiceSharp.General
{
    /// <summary>
    /// An <see cref="ITypeDictionary{V}"/> that tracks both inheritance and implemented interfaces.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: base classes and interfaces are resolved on demand (<see cref="TypeIndex{V}"/>) instead of by reflection when adding.
    /// </remarks>
    /// <typeparam name="V">The base value type.</typeparam>
    /// <seealso cref="ITypeDictionary{V}" />
    public class InheritedTypeDictionary<V> : ITypeDictionary<V>
    {
        private readonly TypeIndex<V> _index = new();

        /// <inheritdoc/>
        public V this[Type key]
        {
            get
            {
                var result = _index.Assignable(key.ThrowIfNull(nameof(key)), true);
                if (result.IsEmpty)
                    throw new KeyNotFoundException();
                if (result.IsAmbiguous)
                    throw new AmbiguousTypeException(key);
                return result.Value;
            }
        }

        /// <inheritdoc/>
        public int Count => _index.Count;

        /// <inheritdoc/>
        public IEnumerable<Type> Keys => _index.Keys;

        /// <inheritdoc/>
        public IEnumerable<V> Values => _index.Values;

        /// <inheritdoc/>
        public void Add(Type key, V value) => _index.Add(key.ThrowIfNull(nameof(key)), value);

        /// <inheritdoc/>
        public bool Remove(Type key, V value) => _index.Remove(key.ThrowIfNull(nameof(key)), value);

        /// <inheritdoc/>
        public void Clear() => _index.Clear();

        /// <inheritdoc/>
        public bool ContainsKey(Type key) => !_index.Assignable(key.ThrowIfNull(nameof(key)), true).IsEmpty;

        /// <inheritdoc/>
        public bool Contains(V value) => _index.ContainsValue(value.ThrowIfNull(nameof(value)));

        /// <inheritdoc/>
        public IEnumerable<V> GetAllValues(Type key) => _index.Assignable(key.ThrowIfNull(nameof(key)), true).Values;

        /// <inheritdoc/>
        public int GetValueCount(Type key) => _index.Assignable(key.ThrowIfNull(nameof(key)), true).Count;

        /// <inheritdoc/>
        public bool TryGetValue(Type key, out V value)
        {
            var result = _index.Assignable(key.ThrowIfNull(nameof(key)), true);
            if (result.IsEmpty)
            {
                value = default;
                return false;
            }
            if (result.IsAmbiguous)
                throw new AmbiguousTypeException(key);
            value = result.Value;
            return true;
        }
    }
}
